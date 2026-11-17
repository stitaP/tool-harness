"""moestream command line.

  python -m moestream serve  --model mlx-community/Qwen3-Coder-Next-4bit --port 8090   # OpenAI API for ToolHarness
  python -m moestream bench  --model ... [--capacity auto] [--lookahead 2]
  python -m moestream chat   --model ... "Write a function that ..."
  python -m moestream profile --model ... --out coding-profile.json                     # hot experts → --profile
  python -m moestream sweep  --model ... --lookaheads 0,1,2                              # look-ahead trade-off

Engines: `--engine wing` (default) is exact — every routed expert is computed — and hides SSD reads with
look-ahead prefetch. `--engine approx` is the older engine that substitutes cached experts for missing ones
(faster, not exact; see --extra / --extras).

Results are printed and appended to results.jsonl next to this package.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import mlx.core as mx

from .engine import EngineConfig
from .wing import WingConfig
from .load import generate, load_streaming, resolve
from .store import ExpertStore

HERE = Path(__file__).resolve().parent
CODING_PROMPTS = [
    "Write a Python function that parses a CSV file and returns a list of dicts, with type hints and error handling.",
    "In JavaScript, write a debounce(fn, ms) helper and show how to use it on a search input.",
    "Explain what this SQL does and optimise it: SELECT * FROM orders o WHERE o.customer_id IN (SELECT id FROM customers WHERE city='Pune');",
    "Write a bash script that finds the 10 largest files under a directory and prints their sizes in MB.",
    "Refactor this into a class with tests: def area(r): return 3.14*r*r\ndef perim(r): return 2*3.14*r",
    "Write a TypeScript interface for an e-commerce order with line items, and a function computing the total with GST.",
]


def non_expert_gb(model_dir: Path) -> float:
    """Bytes of every tensor that is not a routed expert (resident weights), from the safetensors headers."""
    from .store import _read_header
    total = 0
    for f in model_dir.glob("*.safetensors"):
        header, _ = _read_header(str(f))
        for key, meta in header.items():
            if key != "__metadata__" and ".switch_mlp." not in key:
                total += meta["data_offsets"][1] - meta["data_offsets"][0]
    return total / 1e9


def auto_capacity(model_dir: Path, reserve_gb: float, budget_gb: float | None) -> int:
    """Expert slots per layer that fit the GPU memory budget (macOS's recommended working set by default)."""
    store = ExpertStore(model_dir)
    per_layer = store.expert_bytes(store.layers[0])
    layers = len(store.layers)
    total_experts = store.num_experts
    store.close()
    if budget_gb is None:
        try:
            info = mx.device_info() if hasattr(mx, "device_info") else mx.metal.device_info()
            budget_gb = info.get("max_recommended_working_set_size", 0) / 1e9 or 10.0
        except Exception:
            budget_gb = 10.0
    resident = non_expert_gb(model_dir)
    room = max(0.2, budget_gb - resident - reserve_gb)
    cap = int(room * 1e9 / (per_layer * layers))
    print(f"  GPU budget {budget_gb:.1f} GB − resident weights {resident:.1f} GB − reserve {reserve_gb} GB · "
          f"expert {per_layer/1e6:.2f} MB × {layers} layers → {cap}/{total_experts} slots per layer ({cap/total_experts:.0%})")
    return max(8, min(cap, total_experts))


def make_cfg(a, model_dir):
    cap = auto_capacity(model_dir, a.reserve_gb, a.budget_gb) if a.capacity == "auto" else int(a.capacity)
    if a.engine == "approx":
        return EngineConfig(capacity=cap, extra=a.extra, swaps_per_layer=a.swaps, decay=a.decay, exact_prefill=not a.fast_prefill,
                            io_threads=a.io_threads, profile=a.profile)
    return WingConfig(capacity=cap, lookahead=a.lookahead, guess_extra=a.guess_extra, halve_every=a.halve_every,
                      io_threads=a.io_threads, profile=a.profile, skip_below=a.skip_below)


def record(row: dict):
    with open(HERE.parent / "results.jsonl", "a") as f:
        f.write(json.dumps(row) + "\n")


def run_prompts(model, tok, eng, prompts, max_tokens, warm=1):
    rows = []
    for i, p in enumerate(prompts):
        r = generate(model, tok, eng, p, max_tokens=max_tokens)
        r.pop("text", None) if i < warm else None
        rows.append(r)
        print(f"  [{i+1}/{len(prompts)}] prefill {r['prompt_tokens']} tok in {r['prefill_s']}s · decode {r['decode_tok_s']} tok/s · "
              f"hit {r['hit_rate'] or 0:.0%} · coverage {r['coverage'] or 0:.1%} · reads {r['swaps']}"
              + (f" · guess precision {r['guess_precision']:.0%}" if r.get("guess_precision") is not None else ""))
    return rows


def cmd_bench(a):
    model_dir = resolve(a.model)
    cfg = make_cfg(a, model_dir)
    t = time.perf_counter()
    model, tok, eng = load_streaming(str(model_dir), cfg)
    print(f"  loaded in {time.perf_counter()-t:.1f}s · active memory {mx.get_active_memory()/1e9:.2f} GB")
    prompts = CODING_PROMPTS[: a.prompts]
    run_prompts(model, tok, eng, prompts[:1], 16)          # warm-up: fills the cache for coding
    eng.reset_stats()
    rows = run_prompts(model, tok, eng, prompts, a.tokens)
    dec = [r["decode_tok_s"] for r in rows if r["decode_tok_s"]]
    s = eng.summary()
    out = {"cmd": "bench", "engine": a.engine, "model": a.model, "time": time.strftime("%FT%T"), **s,
           "decode_tok_s_mean": round(sum(dec) / len(dec), 2) if dec else None,
           "peak_memory_gb": round(mx.get_peak_memory() / 1e9, 2)}
    print(json.dumps(out, indent=2))
    record(out)
    if a.save_profile:
        eng.save_profile(a.save_profile)
        print(f"  profile saved to {a.save_profile}")


def cmd_sweep(a):
    if a.engine == "approx":
        for extra in [int(x) for x in a.extras.split(",")]:
            a.extra = extra
            print(f"\n== extra={extra}")
            cmd_bench(a)
        return
    for la in [int(x) for x in a.lookaheads.split(",")]:
        a.lookahead = la
        print(f"\n== lookahead={la}")
        cmd_bench(a)


def cmd_profile(a):
    model_dir = resolve(a.model)
    cfg = make_cfg(a, model_dir)
    model, tok, eng = load_streaming(str(model_dir), cfg)
    prompts = Path(a.prompts_file).read_text().split("\n\n") if a.prompts_file else CODING_PROMPTS
    run_prompts(model, tok, eng, prompts, a.tokens)
    eng.save_profile(a.out)
    print(f"profile with the hottest experts per layer saved to {a.out}")


def cmd_chat(a):
    model_dir = resolve(a.model)
    model, tok, eng = load_streaming(str(model_dir), make_cfg(a, model_dir))
    r = generate(model, tok, eng, a.prompt, max_tokens=a.tokens, on_token=lambda s: print(s, end="", flush=True))
    r.pop("text")
    print("\n" + json.dumps(r))


def cmd_serve(a, passthrough):
    """mlx-lm's OpenAI-compatible server (chat completions, streaming, tool calls, prompt cache) on the streamed model."""
    import threading
    import mlx_lm.server as srv

    model_dir = resolve(a.model)
    cfg = make_cfg(a, model_dir)
    engines = []

    def load(path_or_hf_repo, tokenizer_config=None, return_config=False, **_):
        model, tok, eng, config = load_streaming(str(model_dir), cfg, tokenizer_config=tokenizer_config, return_config=True)
        engines.append(eng)
        print(f"  streamed model ready · active memory {mx.get_active_memory()/1e9:.2f} GB", flush=True)
        return (model, tok, config) if return_config else (model, tok)

    srv.load = load
    orig = srv.ModelProvider._load

    def _load(self, *args, **kw):
        orig(self, *args, **kw)
        self.is_batchable = False        # one sequence at a time: the expert cache serves a single stream best
    srv.ModelProvider._load = _load
    orig_get = srv.ModelProvider.load

    def get(self, model_path, adapter_path=None, draft_model_path=None):
        # any model name a client sends (e.g. ToolHarness's alias) means the one streamed model: never reload
        return orig_get(self, "default_model", None, "default_model")
    srv.ModelProvider.load = get

    def report():
        last = -1
        while True:
            time.sleep(a.report_every)
            s = engines[-1].summary() if engines else None
            if s and s.get("steps") != last:
                last = s.get("steps")
                print("  [moestream] " + json.dumps({k: (round(v, 3) if isinstance(v, float) else v) for k, v in s.items()}), flush=True)
    if a.report_every > 0:
        threading.Thread(target=report, daemon=True).start()

    sys.argv = ["mlx_lm.server", "--model", str(model_dir), "--host", a.host, "--port", str(a.port),
                "--prefill-step-size", str(a.prefill_step_size), "--decode-concurrency", "1",
                "--prompt-concurrency", "1", *passthrough]
    srv.main()


def main(argv=None):
    ap = argparse.ArgumentParser(prog="moestream", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("serve", "bench", "sweep", "profile", "chat"):
        p = sub.add_parser(name)
        p.add_argument("--model", default="mlx-community/Qwen3-Coder-Next-4bit")
        p.add_argument("--engine", choices=("wing", "approx"), default="wing")
        p.add_argument("--lookahead", type=int, default=2, help="wing: layers ahead whose experts are guessed and prefetched")
        p.add_argument("--guess-extra", type=int, default=0, help="wing: extra router candidates per guess")
        p.add_argument("--skip-below", type=float, default=0.0,
                       help="wing, NOT exact when > 0: in decode, leave out a routed expert that is not in memory yet if its "
                            "normalised routing weight is below this (e.g. 0.1); the others are re-weighted")
        p.add_argument("--halve-every", type=int, default=64, help="wing: LFU counts halve every N tokens")
        p.add_argument("--capacity", default="auto", help="experts cached per layer, or 'auto' (fits GPU memory)")
        p.add_argument("--budget-gb", type=float, default=None, help="GPU memory budget (default: macOS recommended working set)")
        p.add_argument("--reserve-gb", type=float, default=1.5, help="kept free for KV cache and activations")
        p.add_argument("--extra", type=int, default=6, help="router candidates searched for a cached substitute (0 = drop misses)")
        p.add_argument("--decay", type=float, default=0.97, help="approx: LFU score decay per token (lower follows recent tokens faster)")
        p.add_argument("--swaps", type=int, default=4, help="experts swapped in per layer per token")
        p.add_argument("--io-threads", type=int, default=4, help="parallel SSD reads (the M4 256 GB SSD peaks at 2-8)")
        p.add_argument("--fast-prefill", action="store_true", help="prompt uses cached experts only (no SSD wait)")
        p.add_argument("--profile", default=None, help="JSON profile of experts to pin/preload")
        p.add_argument("--tokens", type=int, default=200)
        if name in ("bench", "sweep"):
            p.add_argument("--prompts", type=int, default=len(CODING_PROMPTS))
            p.add_argument("--save-profile", default=None)
        if name == "sweep":
            p.add_argument("--extras", default="0,3,6,10")
            p.add_argument("--lookaheads", default="0,1,2")
        if name == "serve":
            p.add_argument("--host", default="127.0.0.1")
            p.add_argument("--port", type=int, default=8090)
            p.add_argument("--prefill-step-size", type=int, default=8192,
                           help="prompt tokens per forward pass; larger = each expert read fewer times per prompt")
            p.add_argument("--report-every", type=float, default=30.0, help="seconds between cache reports (0 = off)")
        if name == "profile":
            p.add_argument("--prompts-file", default=None, help="prompts separated by blank lines")
            p.add_argument("--out", default="coding-profile.json")
        if name == "chat":
            p.add_argument("prompt")
    a, rest = ap.parse_known_args(argv)
    if a.cmd == "serve":
        return cmd_serve(a, rest)        # unknown flags go to mlx_lm.server (e.g. --max-tokens, --temp)
    if rest:
        ap.error(f"unrecognized arguments: {' '.join(rest)}")
    {"bench": cmd_bench, "sweep": cmd_sweep, "profile": cmd_profile, "chat": cmd_chat}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
