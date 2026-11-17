"""Score ways of predicting the experts a layer will pick, from TokenWing recordings (record.py), on held-out prompts.

The question a prefetcher must answer: d layers before layer X runs, which experts that are NOT in RAM yet should be
read? Every predictor gives a score per expert; for a read budget B the B best-scored experts not in RAM are "read".
  need recall  = needed experts (picked by X, not in RAM at guess time) that were read / all needed experts
  precision    = read experts that X then picked / reads          (1 - precision = wasted SSD bandwidth)
  recall@k     = share of X's real picks in the predictor's top k (k = the model's pick count), residency ignored

Predictors (all computed from data the engine has at guess time):
  plain        the router trick: layer X's router on the guess input of the source layer X-d (TokenWing today)
  ridge        plain + a learned linear correction of the guess input (ridge regression to X's real logits,
               trained on the other folds; same idea as TokenWing's make_correction.py)
  +prev        bonus for experts X picked for the previous 1 / 2-4 words (experts repeat across words)
  +trans       (d=1) co-occurrence: experts of X that usually follow the source layer's own picks of this word
  +freq        running per-layer pick frequency of this prompt so far
  blend        logistic regression over all the signals above, trained on the other folds
Folds: 4, by recording (position mod 4), so a prompt is never scored by a model trained on it.

usage: python3 evaluate.py --rec RECDIR [--leads 1,2] [--out OUT.json] [--tokenwing SRC]
"""
import argparse, glob, json, os, sys, time
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("--rec", required=True)
ap.add_argument("--leads", default="1,2")
ap.add_argument("--out")
ap.add_argument("--folds", type=int, default=4)
ap.add_argument("--budgets", default="1,2,3,4,6,8")
ap.add_argument("--tokenwing", default=os.path.expanduser("~/Documents/AgenticAI/tokenwing/src/tokenwing-dev"))
a = ap.parse_args()
sys.path.insert(0, os.path.join(a.tokenwing, "tokenwing-tools", "correction"))
from recording import Rec, guess_pairs  # noqa: E402

LEADS = [int(x) for x in a.leads.split(",")]
BUDGETS = [int(x) for x in a.budgets.split(",")]
dirs = sorted(d for d in glob.glob(os.path.join(a.rec, "*")) if os.path.isdir(d) and os.path.exists(os.path.join(d, "meta.json")))
kinds = json.load(open(os.path.join(a.rec, "kinds.json"))) if os.path.exists(os.path.join(a.rec, "kinds.json")) else {}
print(f"{len(dirs)} recordings", flush=True)


class R:
    """one recording: picks, residency, guess scores, real logits, guess inputs"""
    def __init__(self, d):
        self.name = os.path.basename(d)
        self.rec = r = Rec(d)
        self.W, self.layers, self.E, self.K = r.W, r.layers, r.E, r.K
        self.T = r.truth_mask()                                                  # [W, Ls, E]
        self.res = [r.resident_bits(i) for i in range(4)]                        # lead index -> [W, Ls(SOURCE axis), E]: target pool at guess time
        self.glog = np.nan_to_num(np.asarray(r.logits, np.float32))             # [W, Ls(target), 4, E] guess logits
        self.rl = np.fromfile(d + "/rlogits.f32", np.float32).reshape(self.W, len(self.layers), self.E)
        pj = json.load(open(d + ".pi.json"))
        n_embd = int(pj.get("n_embd") or os.path.getsize(d + ".pi.vec.f32") // (4 * pj["n_words"] * pj["n_layer"]))
        self.vec = np.memmap(d + ".pi.vec.f32", np.float32, "r").reshape(pj["n_words"], pj["n_layer"], n_embd)
        self.vaxis = {L: i for i, L in enumerate(pj["axis_layer"]) if L >= 0}
        assert pj["n_words"] >= self.W, (pj["n_words"], self.W)


recs = [R(d) for d in dirs]
layers, E, K = recs[0].layers, recs[0].E, recs[0].K
pos = {L: i for i, L in enumerate(layers)}
fold_of = [i % a.folds for i in range(len(recs))]


def features(r, at, asrc, d):
    """per (word, expert) signals for target axis at, guessed from source axis asrc; returns dict of [W, E] arrays"""
    W = r.W
    T = r.T[:, at]
    f = {"plain": r.glog[:, at, d - 1]}                     # guess logits are stored at the TARGET axis
    p1 = np.zeros_like(T); p1[1:] = T[:-1]
    p4 = np.zeros_like(T)
    for b in (2, 3, 4):
        p4[b:] |= T[:-b]
    f["prev1"] = p1.astype(np.float32)
    f["prev2_4"] = (p4 & ~p1).astype(np.float32)
    cs = np.cumsum(T, axis=0, dtype=np.float32)
    seen = np.zeros_like(cs); seen[1:] = cs[:-1]
    f["freq"] = np.log1p(seen) - np.log1p(np.arange(W, dtype=np.float32))[:, None]   # log share of past words that used it
    return f


def ridge_fit(Xs, Ys, lam_rel):
    X = np.concatenate(Xs).astype(np.float64); Y = np.concatenate(Ys).astype(np.float64)
    mu = X.mean(0)
    Xc = X - mu
    G = Xc.T @ Xc
    lam = lam_rel * np.trace(G) / G.shape[0]
    B = np.linalg.solve(G + lam * np.eye(G.shape[0], dtype=G.dtype), Xc.T @ (Y - Y.mean(0)))
    return mu.astype(np.float32), B.astype(np.float32), Y.mean(0).astype(np.float32)


def score_counts(sc, T, res):
    """counts for one block: sc, T, res [n, E]"""
    out = {}
    order = np.argsort(-sc, axis=1)
    topk = order[:, :K]
    out["hit_k"] = np.take_along_axis(T, topk, 1).sum(); out["picks"] = T.sum()
    need = T & ~res
    out["need"] = need.sum()
    nr_sc = np.where(res, -np.inf, sc)
    nr_order = np.argsort(-nr_sc, axis=1)
    for B in BUDGETS:
        sel = nr_order[:, :B]
        valid = np.take_along_axis(~res, sel, 1)
        out[f"reads_{B}"] = valid.sum()
        out[f"hits_{B}"] = (np.take_along_axis(need, sel, 1) & valid).sum()
    return out


def add(acc, key, c):
    t = acc.setdefault(key, {})
    for k, v in c.items():
        t[k] = t.get(k, 0) + float(v)


acc, acc_kind, acc_layer = {}, {}, {}
blend_w = {}
t0 = time.time()
for d in LEADS:
    pairs = guess_pairs(recs[0].rec, d)                        # (target axis, source axis)
    for at, asrc in pairs:
        X, L = layers[at], layers[asrc]
        # per-recording signals
        F = [features(r, at, asrc, d) for r in recs]
        Vs = [np.ascontiguousarray(r.vec[:r.W, r.vaxis[L], :]) for r in recs]
        Ys = [r.rl[:, at] - r.glog[:, at, d - 1] for r in recs]               # what the plain guess gets wrong
        # co-occurrence (d=1): counts of (source pick e', target pick e) over the same word
        for fo in range(a.folds):
            tr = [i for i in range(len(recs)) if fold_of[i] != fo]
            te = [i for i in range(len(recs)) if fold_of[i] == fo]
            if not te:
                continue
            mu, Bm, ym = ridge_fit([Vs[i] for i in tr], [Ys[i] for i in tr], 1.0)
            if d == 1:
                C = np.ones((E, E), np.float32)                                  # +1 smoothing
                for i in tr:
                    Ts, Tt = recs[i].T[:, asrc].astype(np.float32), recs[i].T[:, at].astype(np.float32)
                    C += Ts.T @ Tt
                logP = np.log(C / C.sum(1, keepdims=True)) - np.log(1.0 / E)    # lift over uniform
            # blend: logistic regression on the train folds' signals
            def sig_block(i):
                f = F[i]
                ridge = f["plain"] + (Vs[i] - mu) @ Bm + ym
                cols = [f["plain"], ridge, f["prev1"], f["prev2_4"], f["freq"]]
                if d == 1:
                    Ts = recs[i].T[:, asrc].astype(np.float32)
                    cols.append((Ts @ logP) / K)
                return ridge, np.stack(cols, -1)                               # [W, E], [W, E, nf]
            Xb, yb = [], []
            rng = np.random.default_rng(fo * 100 + at)
            for i in tr:
                _, S = sig_block(i)
                T = recs[i].T[:, at]
                pos_ = np.argwhere(T); neg = np.argwhere(~T)
                neg = neg[rng.choice(len(neg), min(len(neg), 8 * len(pos_)), replace=False)]
                for idx, lab in ((pos_, 1.0), (neg, 0.0)):
                    Xb.append(S[idx[:, 0], idx[:, 1]]); yb.append(np.full(len(idx), lab, np.float32))
            Xb = np.concatenate(Xb); yb = np.concatenate(yb)
            m, s = Xb.mean(0), Xb.std(0) + 1e-6
            Z = np.c_[(Xb - m) / s, np.ones(len(Xb), np.float32)]
            w = np.zeros(Z.shape[1], np.float32)
            for _ in range(300):                                                 # plain gradient descent, convex
                p = 1 / (1 + np.exp(-Z @ w))
                w -= 0.5 * (Z.T @ (p - yb) / len(yb) + 1e-4 * w)
            blend_w.setdefault(d, []).append(((w[:-1] / s).tolist()))
            for i in te:
                r = recs[i]
                ridge, S = sig_block(i)
                f = F[i]
                T = r.T[:, at]; res = r.res[d - 1][:, asrc]
                ok = ~np.isnan(np.asarray(r.rec.logits[:, at, d - 1, 0]))
                T, res = T[ok], res[ok]
                if not ok.any():
                    continue
                cand = {
                    "plain": f["plain"],
                    "plain+prev": f["plain"] + 2.0 * f["prev1"] + 1.0 * f["prev2_4"],
                    "ridge": ridge,
                    "ridge+prev": ridge + 2.0 * f["prev1"] + 1.0 * f["prev2_4"],
                    "blend": ((S - m) / s) @ w[:-1],
                    "prev+freq only": 3.0 * f["prev1"] + 1.0 * f["prev2_4"] + f["freq"],
                }
                if d == 1:
                    cand["plain+trans"] = f["plain"] + S[..., -1]
                for nm, sc in cand.items():
                    c = score_counts(sc[ok], T, res)
                    add(acc, (d, nm), c)
                    add(acc_kind, (d, nm, kinds.get(r.name, "?")), c)
                    add(acc_layer, (d, nm, X), c)
        print(f"lead {d} layer {X} done ({time.time() - t0:.0f} s)", flush=True)


def table(t):
    o = {"recall@k": round(t["hit_k"] / max(t["picks"], 1), 4)}
    for B in BUDGETS:
        o[f"B{B}"] = {"need_recall": round(t[f"hits_{B}"] / max(t["need"], 1), 4),
                      "precision": round(t[f"hits_{B}"] / max(t[f"reads_{B}"], 1), 4)}
    return o


res = {"recordings": [r.name for r in recs], "words": int(sum(r.W for r in recs)), "k": K, "leads": LEADS,
       "summary": {f"d{d}/{nm}": table(t) for (d, nm), t in acc.items()},
       "by_kind": {f"d{d}/{nm}/{kd}": table(t) for (d, nm, kd), t in acc_kind.items() if nm in ("plain", "ridge+prev", "blend")},
       "by_layer_B4": {f"d{d}/{nm}/{X}": table(t)["B4"] for (d, nm, X), t in acc_layer.items() if nm in ("plain", "blend")},
       "blend_weights_mean": {d: np.mean(np.array(v), 0).round(3).tolist() for d, v in blend_w.items()},
       "blend_features": ["plain", "ridge", "prev1", "prev2_4", "freq", "trans(d=1)"]}
if a.out:
    json.dump(res, open(a.out, "w"), indent=1)
for k, v in res["summary"].items():
    print(f"{k:22s} recall@{K} {v['recall@k']:.3f} | " + "  ".join(f"B{B}: need {v[f'B{B}']['need_recall']:.3f} prec {v[f'B{B}']['precision']:.3f}" for B in (2, 4, 6)))
