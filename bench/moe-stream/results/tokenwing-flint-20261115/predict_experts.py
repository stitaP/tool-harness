"""How predictable are Flint's experts? Captures each MoE layer's input and real routing while teacher-forcing the
exact answers, then scores predictors of upcoming layers' experts (recall of the real top-6 for a budget of k guesses).

usage: python predict_experts.py BENCH_JSONL EXACT_ROW OUT_JSON
"""
import json, sys
import numpy as np
import mlx.core as mx
from mlx_lm.models.cache import make_prompt_cache
from moestream.wing import WingConfig
from moestream.load import load_streaming

MODEL = "/Users/prasu/Documents/AgenticAI/MLX/Flint-40B-A2.5B-abliterated-MLX-4bit"
PROMPTS = [
    "Write a Python function that parses a CSV file into a list of dicts, with a docstring and type hints.",
    "Explain the difference between a mutex and a semaphore, then show a short C example of each.",
    "Write a TypeScript function that debounces another function, with a usage example.",
]
jsonl, exact_name, out = sys.argv[1:4]
answers = next(json.loads(l) for l in open(jsonl) if json.loads(l)["name"] == exact_name)["texts"]
model, tok, eng = load_streaming(MODEL, WingConfig(capacity=64))

rec = {}            # layer -> list of (x[2048], ids[6]) per decoded token
class Rec:
    def __init__(self, inner, li): self.inner, self.li = inner, li
    def __call__(self, x, idx):
        if int(np.prod(x.shape[:-1])) == 1:
            mx.eval(x, idx)
            rec.setdefault(self.li, []).append((np.array(x.astype(mx.float32)).reshape(-1), np.array(idx).reshape(-1)))
        return self.inner(x, idx)
gates = {}
for li in eng.order:
    block = model.layers[li].mlp
    gates[li] = block.gate
    block.switch_mlp = Rec(block.switch_mlp, li)

seq_start = []      # token index where each answer starts (for prev-token predictor)
for prompt, answer in zip(PROMPTS, answers):
    p = tok.apply_chat_template([{"role": "user", "content": prompt}], add_generation_prompt=True, tokenize=False)
    cache = make_prompt_cache(model)
    mx.eval(model(mx.array(tok.encode(p))[None], cache=cache)); eng.after_token()
    seq_start.append(len(rec.get(eng.order[0], [])))
    for t in tok.encode(answer, add_special_tokens=False):
        mx.eval(model(mx.array([[t]]), cache=cache)); eng.after_token()
    print("answer done", len(rec[eng.order[0]]), flush=True)

L = eng.order
T = len(rec[L[0]])
X = {li: np.stack([r[0] for r in rec[li]]) for li in L}
Y = {li: np.stack([r[1] for r in rec[li]]) for li in L}
first = np.zeros(T, bool); first[seq_start] = True
K = [6, 8, 10, 12, 16, 24]

def topk(scores, k): return np.argsort(-scores, axis=-1)[:, :k]
def recall(pred, true):
    return float(np.mean([len(set(p) & set(t)) / len(t) for p, t in zip(pred, true)]))
def logits(li, x): return np.array(gates[li](mx.array(x)).astype(mx.float32))

res = {"tokens": T, "layers": len(L), "top_k": int(Y[L[0]].shape[1])}
# cross-layer router (Fate / pre-gating style): layer L+d's router on layer L's input
for d in (1, 2, 3):
    for k in K:
        r = [recall(topk(logits(L[i + d], X[L[i]]), k), Y[L[i + d]]) for i in range(len(L) - d)]
        res[f"cross_d{d}_k{k}"] = round(float(np.mean(r)), 4)
# temporal: same layer, previous token(s)
for back in (1, 2, 4):
    r = []
    for li in L:
        pred = [set(np.concatenate([Y[li][t - b] for b in range(1, back + 1) if t - b >= 0])) for t in range(T)]
        ok = [i for i in range(T) if not first[i]]
        r.append(np.mean([len(pred[i] & set(Y[li][i])) / 6 for i in ok]))
        res.setdefault(f"prev{back}_size", []).append(np.mean([len(pred[i]) for i in ok]))
    res[f"prev{back}_recall"] = round(float(np.mean(r)), 4)
    res[f"prev{back}_size"] = round(float(np.mean(res[f"prev{back}_size"])), 1)
# per-layer d=1 recall at k=6 / k=12 (which layers are hard)
res["cross_d1_k6_by_layer"] = {int(L[i + 1]): round(recall(topk(logits(L[i + 1], X[L[i]]), 6), Y[L[i + 1]]), 3) for i in range(len(L) - 1)}
res["cross_d1_k12_by_layer"] = {int(L[i + 1]): round(recall(topk(logits(L[i + 1], X[L[i]]), 12), Y[L[i + 1]]), 3) for i in range(len(L) - 1)}
# router confidence: how often the 6th expert's score is close to the 7th (ambiguous picks)
gap = []
for li in L:
    s = np.sort(1 / (1 + np.exp(-logits(li, X[li]))), axis=-1)[:, ::-1]
    gap.append(np.mean((s[:, 5] - s[:, 6]) < 0.02))
res["share_close_6th_7th"] = round(float(np.mean(gap)), 4)
# ceiling: union of cross d=1 top-k and previous token
for k in (6, 10):
    r = []
    for i in range(len(L) - 1):
        pk = topk(logits(L[i + 1], X[L[i]]), k); li = L[i + 1]
        r.append(np.mean([len((set(pk[t]) | (set(Y[li][t - 1]) if not first[t] else set())) & set(Y[li][t])) / 6 for t in range(T)]))
    res[f"cross_d1_k{k}_plus_prev1"] = round(float(np.mean(r)), 4)
json.dump(res, open(out, "w"), indent=1)
print(json.dumps({k: v for k, v in res.items() if "by_layer" not in k}, indent=1))
