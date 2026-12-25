#!/usr/bin/env python3
"""
Feasibility of turning dense Qwen3-4B into a sparse (mixture-of-experts style) model WITHOUT retraining.

For every layer the feed-forward block has 9728 neurons. We keep only a fraction of them per token and measure the damage:

  neuron-topk   keep the top fraction of neurons per token (oracle: the best any neuron-level router could do)
  group-oracle  neurons split into G groups ("experts"); keep the top-m groups per token, chosen by an oracle that sees the true activations
  group-router  same, but the groups are chosen by a small linear router fitted on calibration text (a realistic router)

Partitions: contiguous (arbitrary) or clustered by co-activation on calibration text (what MoEfication does).
Metrics on held-out Modeler-guide text and on the fine-tuning answers: answer NLL, perplexity, next-token agreement with the dense model.
Nothing is trained; weights are never changed. Results are written incrementally to the output directory.
"""
import os, sys, json, math, random, time, argparse
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
import torch, torch.nn.functional as F
from transformers import AutoModelForCausalLM, AutoTokenizer

ap = argparse.ArgumentParser()
ap.add_argument("--gguf-dir", default="/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/models/Qwen3-4B-GGUF")
ap.add_argument("--gguf-file", default="Qwen3-4B-Q8_0.gguf")
ap.add_argument("--data", default="/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/data/training/modeler/modeler_ds")
ap.add_argument("--out", default="/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/data/training/moe_experiments/sparsity")
ap.add_argument("--cal-units", type=int, default=28)
ap.add_argument("--eval-units", type=int, default=22)
ap.add_argument("--unit-tokens", type=int, default=384)
ap.add_argument("--answers", type=int, default=60)
ap.add_argument("--cluster-tokens", type=int, default=3072)
ap.add_argument("--quick", action="store_true")
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
dev = "mps" if torch.backends.mps.is_available() else "cpu"
torch.set_grad_enabled(False)
def log(*x): print(time.strftime("%H:%M:%S"), *x, flush=True)

# ───────────── model
t0 = time.time()
log("loading Qwen3-4B from GGUF (dequantised to fp16) ...")
tok = AutoTokenizer.from_pretrained(a.gguf_dir, gguf_file=a.gguf_file)
model = AutoModelForCausalLM.from_pretrained(a.gguf_dir, gguf_file=a.gguf_file, dtype=torch.float16).to(dev).eval()
cfgm = model.config; NL = cfgm.num_hidden_layers; FF = cfgm.intermediate_size; HID = cfgm.hidden_size
log(f"loaded in {time.time()-t0:.0f}s: {NL} layers, ffn {FF}, hidden {HID}, device {dev}")
layers = model.model.layers

# ───────────── data
random.seed(7)
units = [json.loads(l) for l in open(f"{a.data}/units.jsonl")]
random.shuffle(units)
def chunk(u):
    ids = tok(u["text"], add_special_tokens=False)["input_ids"][:a.unit_tokens]
    return ids if len(ids) >= 64 else None
cal = [c for c in (chunk(u) for u in units[:a.cal_units * 2]) if c][:a.cal_units]
ev = [c for c in (chunk(u) for u in units[a.cal_units * 2:a.cal_units * 2 + a.eval_units * 2]) if c][:a.eval_units]
valid = [json.loads(l) for l in open(f"{a.data}/sft_valid.jsonl")]
random.shuffle(valid)
ans_rows = []
for r in valid[:a.answers]:
    msgs = [m for m in r["messages"] if m["role"] != "assistant"]
    prompt = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    pi = tok(prompt, add_special_tokens=False)["input_ids"]
    ai = tok(r["messages"][-1]["content"] + "<|im_end|>", add_special_tokens=False)["input_ids"]
    if len(pi) + len(ai) <= 900: ans_rows.append((pi, ai))
log(f"calibration {len(cal)} chunks ({sum(map(len,cal))} tokens), held-out text {len(ev)} chunks ({sum(map(len,ev))} tokens), answers {len(ans_rows)}")

# ───────────── patchable MLP
class State: pass
S = State(); S.mode = "dense"; S.frac = 1.0; S.G = 16; S.m = 16; S.perm = None; S.inv = None; S.router = None; S.collect = None
def kth_largest(x, k):   # values (..., 1): the k-th largest along the last dim, via sort (topk with large k is not reliable on MPS)
    return x.sort(dim=-1, descending=True).values[..., k - 1:k]

def make_forward(il, mlp):
    def fwd(x):
        h = mlp.act_fn(mlp.gate_proj(x)) * mlp.up_proj(x)
        if S.mode == "dense": return mlp.down_proj(h)
        if S.mode == "neuron":
            k = max(1, int(FF * S.frac)); ah = h.abs()
            return mlp.down_proj(h * (ah >= kth_largest(ah, k)).to(h.dtype))
        G, m = S.G, S.m; gs = FF // G
        hp = h[..., S.perm[il]] if S.perm is not None else h
        sc = hp.float().reshape(*hp.shape[:-1], G, gs).pow(2).sum(-1).sqrt()
        if S.collect is not None:      # calibration: remember group scores and inputs for the router fit
            xf = x.float().reshape(-1, HID); xa = torch.cat([xf, torch.ones(xf.shape[0], 1, device=xf.device)], 1)
            c = S.collect[il]; c["xx"] += xa.T @ xa; c["xs"] += xa.T @ sc.reshape(-1, G)
            return mlp.down_proj(h)
        if S.router is not None:
            xf = x.float(); pred = torch.cat([xf, torch.ones(*xf.shape[:-1], 1, device=xf.device)], -1) @ S.router[il]
        else: pred = sc
        if m >= G: sel = torch.ones_like(pred)
        else: sel = (pred >= kth_largest(pred, m)).float()
        hp = hp * sel.repeat_interleave(gs, dim=-1).to(hp.dtype)
        if S.inv is not None: hp = hp[..., S.inv[il]]
        return mlp.down_proj(hp)
    return fwd
for il, ly in enumerate(layers): ly.mlp.forward = make_forward(il, ly.mlp)

# ───────────── evaluation
def run_text(batch=3):
    nll = 0.0; n = 0; agree = 0; top = []
    for i in range(0, len(ev), batch):
        bt = ev[i:i + batch]; L = max(map(len, bt))
        ids = torch.full((len(bt), L), tok.pad_token_id or 0); att = torch.zeros(len(bt), L, dtype=torch.long)
        for j, s in enumerate(bt): ids[j, :len(s)] = torch.tensor(s); att[j, :len(s)] = 1
        lg = model(input_ids=ids.to(dev), attention_mask=att.to(dev)).logits[:, :-1].float()
        tg = ids[:, 1:].to(dev); mk = att[:, 1:].to(dev).bool()
        nll += F.cross_entropy(lg[mk], tg[mk], reduction="sum").item(); n += int(mk.sum())
        top.append(lg.argmax(-1)[mk].cpu())
    return nll / n, torch.cat(top)
def run_answers():
    nll = 0.0; n = 0
    for pi, ai in ans_rows:
        ids = torch.tensor([pi + ai]).to(dev)
        lg = model(input_ids=ids).logits[0, len(pi) - 1:-1].float()
        nll += F.cross_entropy(lg, torch.tensor(ai).to(dev), reduction="sum").item(); n += len(ai)
    return nll / n

results = []; ref_top = None
def measure(name, **kw):
    global ref_top
    t = time.time()
    t_nll, top = run_text(); a_nll = run_answers()
    if ref_top is None: ref_top = top
    agree = (top == ref_top).float().mean().item()
    r = dict(name=name, **kw, text_ppl=math.exp(t_nll), text_nll=t_nll, answer_nll=a_nll, agreement=agree, secs=round(time.time() - t, 1))
    results.append(r); json.dump(results, open(f"{a.out}/results.json", "w"), indent=1)
    base = results[0]
    log(f"{name:34s} active {kw.get('active', 1.0):5.3f}  text ppl {r['text_ppl']:7.2f} ({r['text_ppl']/base['text_ppl']:.3f}x)  answer nll {a_nll:.3f} ({a_nll-base['answer_nll']:+.3f})  agree {agree*100:5.1f}%")
    return r

log("dense baseline"); S.mode = "dense"; measure("dense", active=1.0)

# ───────────── neuron-level oracle
S.mode = "neuron"
for f in ([0.5, 0.25] if a.quick else [0.5, 0.35, 0.25, 0.125]):
    S.frac = f; measure(f"neuron top-{int(f*100)}% (oracle)", active=f, kind="neuron")

# ───────────── calibration: activity for clustering, then router fit
def calibrate_partition(G):
    log(f"calibrating {G}-group partition (co-activation clustering) ...")
    bits = [[] for _ in range(NL)]; seen = 0
    def mk(il, mlp):
        def fwd(x):
            h = mlp.act_fn(mlp.gate_proj(x)) * mlp.up_proj(x)
            ah = h.abs().float(); thr = kth_largest(ah, FF // 4)
            bits[il].append((ah >= thr).reshape(-1, FF).cpu())
            return mlp.down_proj(h)
        return fwd
    saved = [ly.mlp.forward for ly in layers]
    for il, ly in enumerate(layers): ly.mlp.forward = mk(il, ly.mlp)
    for s in cal:
        if seen >= a.cluster_tokens: break
        model(input_ids=torch.tensor([s]).to(dev)); seen += len(s)
    for il, ly in enumerate(layers): ly.mlp.forward = saved[il]
    perm, inv = [], []
    gs = FF // G
    for il in range(NL):
        M = torch.cat(bits[il])[:a.cluster_tokens].to(dev).half()          # tokens x neurons
        V = F.normalize(M.T.float() - M.T.float().mean(1, keepdim=True), dim=1)  # neurons x tokens, centred, unit length
        cent = V[torch.randperm(FF, device=dev)[:G]].clone()
        for _ in range(12):
            sim = V @ cent.T; asg = sim.argmax(1)
            for g in range(G):
                msk = asg == g
                if msk.any(): cent[g] = F.normalize(V[msk].mean(0), dim=0)
        # balanced assignment: neurons in order of how sure they are, each group holds exactly FF/G neurons
        sim = V @ cent.T; order = (sim.max(1).values - sim.median(1).values).argsort(descending=True).cpu().tolist()
        simc = sim.cpu(); cap = [gs] * G; groups = [[] for _ in range(G)]
        for n in order:
            for g in simc[n].argsort(descending=True).tolist():
                if cap[g] > 0: groups[g].append(n); cap[g] -= 1; break
        p = torch.tensor([n for g in groups for n in g], device=dev); perm.append(p); inv.append(p.argsort())
        bits[il] = None
    return perm, inv

def fit_router(G):
    log(f"fitting linear routers for {G} groups on calibration text ...")
    S.collect = [dict(xx=torch.zeros(HID + 1, HID + 1, device=dev), xs=torch.zeros(HID + 1, G, device=dev)) for _ in range(NL)]
    S.mode = "group"; S.G = G; S.m = G; S.router = None
    for s in cal: model(input_ids=torch.tensor([s]).to(dev))
    R = []
    for c in S.collect:
        A = c["xx"] + 1e-2 * torch.eye(HID + 1, device=dev) * c["xx"].diag().mean()
        R.append(torch.linalg.solve(A.cpu(), c["xs"].cpu()).to(dev))
    S.collect = None
    return R

for G in ([16] if a.quick else [16, 32]):
    perm_c, inv_c = calibrate_partition(G)
    S.mode = "group"; S.G = G
    S.perm = S.inv = None
    for mfrac in [0.5, 0.25, 0.125]:
        S.m = max(1, int(G * mfrac)); S.router = None
        measure(f"G{G} contiguous oracle m={S.m}", active=S.m / G, kind="group-contiguous-oracle", groups=G)
    S.perm, S.inv = perm_c, inv_c
    for mfrac in [0.5, 0.25, 0.125]:
        S.m = max(1, int(G * mfrac)); S.router = None
        measure(f"G{G} clustered oracle m={S.m}", active=S.m / G, kind="group-clustered-oracle", groups=G)
    S.router = fit_router(G); S.perm, S.inv = perm_c, inv_c; S.mode = "group"; S.G = G
    for mfrac in [0.5, 0.25, 0.125]:
        S.m = max(1, int(G * mfrac))
        measure(f"G{G} clustered ROUTER m={S.m}", active=S.m / G, kind="group-clustered-router", groups=G)
    S.router = None

# ───────────── speed estimate from bytes read per token
attn = 2 * HID * (cfgm.num_attention_heads * cfgm.head_dim) + 2 * HID * (cfgm.num_key_value_heads * cfgm.head_dim)
ffn = 3 * HID * FF; head = cfgm.vocab_size * HID
for r in results:
    f = r["active"]; tot = NL * (attn + ffn * f) + head
    r["weights_read_B"] = tot / 1e9; r["speedup_same_quant"] = (NL * (attn + ffn) + head) / tot
json.dump(results, open(f"{a.out}/results.json", "w"), indent=1)
log("done")
