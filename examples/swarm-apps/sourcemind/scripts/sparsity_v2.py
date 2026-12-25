#!/usr/bin/env python3
"""
V2: shared always-on neurons + finer clustered groups + magnitude-correlation clustering.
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
ap.add_argument("--cluster-chunks", type=int, default=60)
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

# ───────────── patchable MLP (v2)
class State: pass
S = State(); S.mode = "dense"; S.cfg = None; S.collect = None; S.router = None
def kth_largest(x, k): return x.sort(dim=-1, descending=True).values[..., k - 1:k]

def make_forward(il, mlp):
    def fwd(x):
        h = mlp.act_fn(mlp.gate_proj(x)) * mlp.up_proj(x)
        if S.mode == "dense": return mlp.down_proj(h)
        if S.mode == "stats":
            hh = h.abs().half().reshape(-1, FF); S.stats[il].append(hh[S.pick[S.pick < hh.shape[0]]].cpu()); return mlp.down_proj(h)
        c = S.cfg; P = c["perm"][il]; ns = c["ns"]; G = c["G"]; gs = (FF - ns) // G
        hp = h[..., P]
        routed = hp[..., ns:]
        sc = routed.float().reshape(*routed.shape[:-1], G, gs).pow(2).sum(-1).sqrt()
        if S.collect is not None:
            xf = x.float().reshape(-1, HID); xa = torch.cat([xf, torch.ones(xf.shape[0], 1, device=xf.device)], 1)
            cc = S.collect[il]; cc["xx"] += xa.T @ xa; cc["xs"] += xa.T @ sc.reshape(-1, G)
            return mlp.down_proj(h)
        if S.router is not None:
            xf = x.float(); pred = torch.cat([xf, torch.ones(*xf.shape[:-1], 1, device=xf.device)], -1) @ S.router[il]
        else: pred = sc
        sel = (pred >= kth_largest(pred, c["m"])).float().repeat_interleave(gs, dim=-1).to(hp.dtype)
        hp = torch.cat([hp[..., :ns], routed * sel], -1)
        return mlp.down_proj(hp[..., c["inv"][il]])
    return fwd
for il, ly in enumerate(layers): ly.mlp.forward = make_forward(il, ly.mlp)

def run_text(batch=3):
    nll = 0.0; n = 0; top = []
    for i in range(0, len(ev), batch):
        bt = ev[i:i + batch]; L = max(map(len, bt))
        ids = torch.full((len(bt), L), tok.pad_token_id or 0); att = torch.zeros(len(bt), L, dtype=torch.long)
        for j, s in enumerate(bt): ids[j, :len(s)] = torch.tensor(s); att[j, :len(s)] = 1
        lg = model(input_ids=ids.to(dev), attention_mask=att.to(dev)).logits[:, :-1].float()
        tg = ids[:, 1:].to(dev); mk = att[:, 1:].to(dev).bool()
        nll += F.cross_entropy(lg[mk], tg[mk], reduction="sum").item(); n += int(mk.sum()); top.append(lg.argmax(-1)[mk].cpu())
    return nll / n, torch.cat(top)
def run_answers():
    nll = 0.0; n = 0
    for pi, ai in ans_rows:
        lg = model(input_ids=torch.tensor([pi + ai]).to(dev)).logits[0, len(pi) - 1:-1].float()
        nll += F.cross_entropy(lg, torch.tensor(ai).to(dev), reduction="sum").item(); n += len(ai)
    return nll / n
results = []; ref_top = None
def measure(name, active, **kw):
    global ref_top
    t = time.time(); t_nll, top = run_text(); a_nll = run_answers()
    if ref_top is None: ref_top = top
    agree = (top == ref_top).float().mean().item()
    r = dict(name=name, active=active, **kw, text_ppl=math.exp(t_nll), answer_nll=a_nll, agreement=agree, secs=round(time.time() - t, 1))
    results.append(r); json.dump(results, open(f"{a.out}/results_v2.json", "w"), indent=1); b = results[0]
    log(f"{name:46s} active {active:5.3f}  ppl {r['text_ppl']:7.2f} ({r['text_ppl']/b['text_ppl']:.3f}x)  ans nll {a_nll:.3f} ({a_nll-b['answer_nll']:+.3f})  agree {agree*100:5.1f}%")

# calibration statistics: |activation| of every neuron on many tokens
cal2 = [c for c in (chunk(u) for u in units[:a.cluster_chunks * 2]) if c][:a.cluster_chunks]  # stats are streamed per chunk and subsampled
ev_ids = {tuple(e[:8]) for e in ev}; cal2 = [c for c in cal2 if tuple(c[:8]) not in ev_ids]
log(f"collecting activation statistics on {len(cal2)} chunks ({sum(map(len,cal2))} tokens)")
S.mode = "stats"; S.stats = [[] for _ in range(NL)]
S.pick = torch.randperm(384, generator=torch.Generator().manual_seed(5))[:100].sort().values.to(dev)  # same 140 positions of every chunk, every layer
for s in cal2: model(input_ids=torch.tensor([s]).to(dev))
A = [torch.cat(x).contiguous() for x in S.stats]
S.stats = None
log(f"stats ready: {A[0].shape[0]} tokens x {FF} neurons per layer")

def build_cfg(method, G, ns, m):
    """method: contig | cluster. ns shared always-on neurons (the most important by mean |h| x down-proj norm)."""
    perm, inv = [], []
    for il in range(NL):
        M = A[il].to(dev).float()
        imp = (M.pow(2).mean(0)).sqrt()                    # RMS activation per neuron
        order = imp.argsort(descending=True)
        shared = order[:ns]; rest = order[ns:]
        if method == "contig": rest = rest.sort().values
        else:
            gs = (FF - ns) // G
            V = M[:, rest].T                                # neurons x tokens, magnitudes
            V = torch.log1p(V * 20)
            V = V - V.mean(1, keepdim=True); V = F.normalize(V, dim=1)
            cent = V[torch.randperm(V.shape[0], device=dev)[:G]].clone()
            for _ in range(10):
                asg = (V @ cent.T).argmax(1)
                for g in range(G):
                    mk = asg == g
                    if mk.any(): cent[g] = F.normalize(V[mk].mean(0), dim=0)
            sim = (V @ cent.T).cpu(); srt = sim.argsort(dim=1, descending=True)
            conf = (sim.max(1).values - sim.median(1).values).argsort(descending=True).tolist()
            cap = [gs] * G; groups = [[] for _ in range(G)]
            for n in conf:
                for g in srt[n].tolist():
                    if cap[g] > 0: groups[g].append(n); cap[g] -= 1; break
            rest = rest[torch.tensor([n for g in groups for n in g], device=dev)]
        p = torch.cat([shared, rest]); perm.append(p); inv.append(p.argsort())
    return dict(perm=perm, inv=inv, ns=ns, G=G, m=m)

def fit_router(cfg):
    G = cfg["G"]; S.collect = [dict(xx=torch.zeros(HID + 1, HID + 1, device=dev), xs=torch.zeros(HID + 1, G, device=dev)) for _ in range(NL)]
    S.mode = "group"; S.cfg = dict(cfg, m=G); S.router = None
    for s in cal2[:40]: model(input_ids=torch.tensor([s]).to(dev))
    R = []
    for c in S.collect:
        Am = c["xx"] + 1e-2 * torch.eye(HID + 1, device=dev) * c["xx"].diag().mean()
        R.append(torch.linalg.solve(Am.cpu(), c["xs"].cpu()).to(dev))
    S.collect = None; return R

S.mode = "dense"; measure("dense", 1.0)
plan = []   # (method, G, shared, active-target fraction)
for tgt in (0.5, 0.25):
    plan += [("contig", 64, 0, tgt), ("cluster", 64, 0, tgt), ("cluster", 64, 1024, tgt), ("cluster", 128, 1024, tgt)]
for method, G, ns, tgt in plan:
    gs = (FF - ns) // G; m = max(1, round((tgt * FF - ns) / gs))
    if m < 1 or ns >= tgt * FF: continue
    active = (ns + m * gs) / FF
    cfg = build_cfg(method, G, ns, m); S.mode = "group"; S.cfg = cfg; S.router = None
    measure(f"{method} G{G} shared{ns} m={m} ORACLE", active, kind="oracle", method=method, G=G, shared=ns)
    cfg_keep = cfg
    if method == "cluster" and tgt == 0.5:
        S.router = fit_router(cfg); S.mode = "group"; S.cfg = cfg
        measure(f"{method} G{G} shared{ns} m={m} ROUTER", active, kind="router", method=method, G=G, shared=ns); S.router = None
for r in results:
    r["weights_read_B"] = (NL * (2 * HID * 4096 + 2 * HID * 1024 + 3 * HID * FF * r["active"]) + 151936 * HID) / 1e9
json.dump(results, open(f"{a.out}/results_v2.json", "w"), indent=1); log("done")
