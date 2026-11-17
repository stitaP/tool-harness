"""Top-1 agreement of the approx engine with the exact model, teacher-forced on the exact engine's own answers.

The exact (wing) answers were generated greedily by the same MLX model, so the exact model agrees with them at every
step (up to float noise). Each step here feeds one token (the approx engine's decode path) and checks whether the
approx model's argmax equals the exact answer's next token.

usage: python agree.py BENCH_JSONL EXACT_ROW_NAME CAPACITY EXTRA SWAPS
"""
import json, sys, time
import mlx.core as mx
from mlx_lm.models.cache import make_prompt_cache
from moestream.engine import EngineConfig
from moestream.wing import WingConfig
from moestream.load import load_streaming

MODEL = "/Users/prasu/Documents/AgenticAI/MLX/Flint-40B-A2.5B-abliterated-MLX-4bit"
PROMPTS = [
    "Write a Python function that parses a CSV file into a list of dicts, with a docstring and type hints.",
    "Explain the difference between a mutex and a semaphore, then show a short C example of each.",
    "Write a TypeScript function that debounces another function, with a usage example.",
]
jsonl, exact_name, cap, extra, swaps = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
exact = next(json.loads(l) for l in open(jsonl) if json.loads(l)["name"] == exact_name)["texts"]
skip = float(sys.argv[6]) if len(sys.argv) > 6 else 0.0
cfg = WingConfig(capacity=cap, skip_below=skip) if extra < 0 else EngineConfig(capacity=cap, extra=extra, swaps_per_layer=swaps, decay=float(sys.argv[7]) if len(sys.argv) > 7 else 0.97)   # extra < 0: exact engine
model, tok, eng = load_streaming(MODEL, cfg)

agree = total = 0
for prompt, answer in zip(PROMPTS, exact):
    p = tok.apply_chat_template([{"role": "user", "content": prompt}], add_generation_prompt=True, tokenize=False)
    pid = tok.encode(p)
    rid = tok.encode(answer, add_special_tokens=False)
    cache = make_prompt_cache(model)
    logits = model(mx.array(pid)[None], cache=cache)[:, -1, :]      # exact prompt path
    mx.eval(logits)
    eng.after_token()
    for i, t in enumerate(rid):
        agree += int(mx.argmax(logits, axis=-1).item() == t)
        total += 1
        logits = model(mx.array([[t]]), cache=cache)[:, -1, :]
        mx.eval(logits)
        eng.after_token()
s = eng.summary()
row = {"kind": "approx-agreement", "exact": exact_name, "capacity": cap, "extra": extra, "swaps": swaps, "skip_below": skip, "decay": cfg.decay if hasattr(cfg, "decay") else None,
       "top1_agreement": round(agree / total, 4), "tokens": total, "coverage": s.get("coverage"), "hit_rate": s.get("hit_rate"),
       "dropped": s.get("dropped"), "substituted": s.get("substituted"), "time": time.strftime("%FT%T")}
print(json.dumps(row), flush=True)
