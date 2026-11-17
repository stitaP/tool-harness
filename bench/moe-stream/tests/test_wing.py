"""Exactness and bookkeeping tests for the wing engine on a tiny quantized Qwen3-Next model.

    python -m pytest tests -q
"""
import json

import mlx.core as mx
import numpy as np
import pytest
from mlx_lm.models.cache import make_prompt_cache
from mlx_lm.utils import load_model

from test_engine import E, IDS, model_dir  # noqa: F401  (fixture)
from moestream.store import ExpertStore
from moestream.wing import WingConfig, WingEngine


def wing_model(model_dir, **kw):
    m, _ = load_model(model_dir, lazy=True)
    eng = WingEngine(m, model_dir, WingConfig(**kw)).attach()
    mx.eval(m.parameters())
    return m, eng


def greedy_trace(m, ids, steps):
    """Prefill `ids`, then decode `steps` greedy tokens; returns the logits of every step."""
    cache = make_prompt_cache(m)
    logits = m(ids, cache=cache)[:, -1]
    mx.eval(logits)
    out = [logits]
    for _ in range(steps):
        tok = mx.argmax(logits, axis=-1).reshape(1, 1)
        logits = m(tok, cache=cache)[:, -1]
        mx.eval(logits)
        out.append(logits)
    return out


@pytest.fixture(scope="module")
def reference(model_dir):
    m, _ = load_model(model_dir)
    return greedy_trace(m, IDS, 12)


def check_consistent(eng, capacity):
    for c in eng.caches.values():
        live = c.slot_expert[c.slot_expert >= 0]
        assert len(live) == len(set(live.tolist())) <= capacity
        for s, e in enumerate(c.slot_expert):
            if e >= 0:
                assert c.expert_slot[e] == s
        assert (c.expert_slot >= 0).sum() == len(live)


def test_read_into_writes_exact_bytes(model_dir):
    store = ExpertStore(model_dir)
    want = store.read(1, [9])
    dest = {k: np.zeros_like(v[0]) for k, v in want.items()}
    n = store.read_into(1, 9, dest)
    assert n == store.expert_bytes(1)
    for k in want:
        assert np.array_equal(dest[k], want[k][0])


@pytest.mark.parametrize("lookahead", [0, 2])
@pytest.mark.parametrize("capacity", [E, 6])
def test_decode_is_exact(model_dir, reference, capacity, lookahead):
    m, eng = wing_model(model_dir, capacity=capacity, lookahead=lookahead)
    got = greedy_trace(m, IDS, 12)
    for r, g in zip(reference, got):
        assert mx.allclose(r, g, atol=1e-4).item()
    s = eng.summary()
    assert s["coverage"] == 1.0 and s["steps"] == 12
    check_consistent(eng, capacity)
    if lookahead:
        assert s["guess_issued"] > 0 and 0 <= s["guess_precision"] <= 1
    eng.close()


def test_prompt_larger_than_cache_runs_in_chunks(model_dir, reference):
    # 8 prompt tokens × top-4 touch more than 5 experts per layer, so every layer runs chunked
    m, eng = wing_model(model_dir, capacity=5, lookahead=2)
    got = greedy_trace(m, IDS, 12)
    for r, g in zip(reference, got):
        assert mx.allclose(r, g, atol=1e-4).item()
    assert eng.stats.prompt_miss > 5
    check_consistent(eng, 5)
    eng.close()


def test_stock_stream_generate_matches(model_dir):
    """mlx-lm's own generator (async_eval pipelining) drives the engine unchanged."""
    from mlx_lm.generate import generate_step

    ref, _ = load_model(model_dir)
    m, eng = wing_model(model_dir, capacity=6, lookahead=2)
    want = [int(t) for t, _ in zip((y for y, _ in generate_step(IDS[0], ref, max_tokens=10)), range(10))]
    got = [int(t) for t, _ in zip((y for y, _ in generate_step(IDS[0], m, max_tokens=10)), range(10))]
    assert got == want
    eng.close()


def test_lfu_halving_and_eviction_order(model_dir):
    m, eng = wing_model(model_dir, capacity=6, lookahead=0, halve_every=4)
    c = eng.caches[0]
    c.observe(np.array([[1, 2, 3, 4]]), 1)
    c.observe(np.array([[1, 2, 3, 4]]), 1)
    c.observe(np.array([[1, 2, 5, 6]]), 1)
    assert c.count[1] == 3 and c.count[5] == 1
    c.observe(np.array([[1, 7, 8, 9]]), 1)          # 4th token: counts halve
    assert c.count[1] == 2 and c.count[7] == 0.5
    eng.close()


def test_profile_preloads_and_pins(model_dir, tmp_path):
    prof = tmp_path / "p.json"
    prof.write_text(json.dumps({str(l): [15, 14, 13, 12] for l in range(4)}))
    m, eng = wing_model(model_dir, capacity=6, profile=str(prof))
    for c in eng.caches.values():
        assert {15, 14, 13, 12} <= set(c.slot_expert.tolist())
        assert c.pinned == {15, 14, 13}
    greedy_trace(m, IDS, 4)
    for c in eng.caches.values():
        assert {15, 14, 13} <= set(c.slot_expert.tolist())       # pinned survive eviction
    eng.save_profile(tmp_path / "out.json")
    assert set(json.loads((tmp_path / "out.json").read_text())) == {"0", "1", "2", "3"}
    eng.close()


def test_bf16_scales_are_exact(tmp_path):
    """mlx-community checkpoints store scales/biases in bfloat16: slots hold raw uint16 and compute through a view."""
    import mlx.nn as nn
    from mlx.utils import tree_flatten
    from test_engine import CONFIG
    from mlx_lm.models.qwen3_next import Model, ModelArgs

    mx.random.seed(1)
    m = Model(ModelArgs.from_dict(CONFIG))
    for layer in m.layers:
        layer.mlp.gate.weight = mx.random.normal(layer.mlp.gate.weight.shape) * 2.0
    m.set_dtype(mx.bfloat16)
    nn.quantize(m, group_size=32, bits=4, class_predicate=lambda p, mod: hasattr(mod, "to_quantized") and not p.endswith("mlp.gate") and not p.endswith("shared_expert_gate"))
    mx.save_safetensors(str(tmp_path / "model.safetensors"), dict(tree_flatten(m.parameters())))
    (tmp_path / "config.json").write_text(json.dumps(dict(CONFIG, quantization={"group_size": 32, "bits": 4})))
    assert ExpertStore(tmp_path).refs[(0, "up_proj", "scales")].dtype == "BF16"
    ref, _ = load_model(tmp_path)
    want = greedy_trace(ref, IDS, 8)
    w, eng = wing_model(tmp_path, capacity=6, lookahead=2)
    got = greedy_trace(w, IDS, 8)
    for r, g in zip(want, got):
        assert mx.allclose(r.astype(mx.float32), g.astype(mx.float32), atol=1e-2).item()
        assert mx.array_equal(mx.argmax(r, -1), mx.argmax(g, -1)).item()
    eng.close()
