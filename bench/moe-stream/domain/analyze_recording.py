"""Analyze TokenWing recordings (--moe-stream-record) of a domain workload.

Answers three questions with the engine's own data:
  1. Where do misses happen?  live hit rate per layer, misses and MB read per word
  2. How good is the look-ahead guess?  recall / precision of the router guess 1-4 layers ahead, by guess width
  3. Does a domain profile help the RAM cache?  builds expert counts from TRAIN recordings and replays the TEST
     recordings' expert picks through simulated caches with the same total slots:
       lru            every slot dynamic (stand-in for the live policy)
       pin-P%         the profile's hottest P% of each layer's slots pinned, the rest LRU
       static         every slot pinned from the profile (no eviction at all)
     each with equal slots per layer and with slots allocated per layer from the profile (layers whose picks spread
     wider get more), and the generic usage table (a profile from other prompts) for comparison.
The simulation counts demand misses only (no guesses), so its absolute hit rates differ from the engine's; it is for
comparing policies on the same picks.

usage: python3 analyze_recording.py --train DIR [DIR ...] --test DIR [DIR ...] [--slots 112] [--expert-mb 1.9]
                                    [--generic USAGE.json] [--out OUT.json] [--tokenwing TOKENWING_SRC_DIR]
"""
import argparse, json, os, sys
from collections import OrderedDict
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("--train", nargs="+", required=True)
ap.add_argument("--test", nargs="+", required=True)
ap.add_argument("--slots", type=int, default=112)
ap.add_argument("--expert-mb", type=float, default=1.9)
ap.add_argument("--generic", help="a usage table from other prompts (tokenwing usage v1)")
ap.add_argument("--out")
ap.add_argument("--tokenwing", default=os.environ.get("TOKENWING_SRC", ""))
a = ap.parse_args()
sys.path.insert(0, os.path.join(a.tokenwing, "tokenwing-tools", "correction"))
from recording import Rec  # noqa: E402

train = [Rec(d) for d in a.train]
test = [Rec(d) for d in a.test]
r0 = test[0]
layers, E, K = r0.layers, r0.E, r0.K
Ls = len(layers)
out = {"train_words": sum(r.W for r in train), "test_words": sum(r.W for r in test), "layers": Ls, "experts": E, "k": K, "slots": a.slots}

# ── 1. live misses ─────────────────────────────────────────────────────────────
tres = np.concatenate([r.tres for r in train + test])           # [W, Ls, K] 1 = was in RAM at the pick
hit_l = tres.mean(axis=(0, 2))
miss_per_word = float((1 - tres).sum(axis=(1, 2)).mean())
out["live_hit_rate"] = round(float(tres.mean()), 4)
out["live_misses_per_word"] = round(miss_per_word, 1)
out["live_miss_mb_per_word"] = round(miss_per_word * a.expert_mb, 1)
out["live_hit_by_layer"] = {int(L): round(float(h), 3) for L, h in zip(layers, hit_l)}
worst = np.argsort(hit_l)[:6]
out["live_worst_layers"] = [[int(layers[i]), round(float(hit_l[i]), 3)] for i in worst]

# ── 2. look-ahead guess quality ────────────────────────────────────────────────
from recording import guess_pairs  # noqa: E402
gq = {}
for d in (1, 2, 3, 4):
    for width in (K, K + 2, 2 * K, 3 * K):
        rec_sum = prec_sum = n = 0
        for r in train + test:
            sc, ok = r.scores(d - 1, ok_out=True)                   # [W, Ls, E] scores for layer layers[a]+d, made at layers[a]
            T = r.truth_mask()
            for at, asrc in guess_pairs(r, d):
                rows = ok[:, asrc]
                if not rows.any():
                    continue
                order, _ = r.ranking(sc[rows, asrc], width)          # [w, width]
                truth = T[rows, at]                                  # [w, E]
                got = np.take_along_axis(truth, order, axis=-1).sum(-1)
                rec_sum += got.sum() / K; prec_sum += got.sum() / width; n += rows.sum()
        if n:
            gq[f"d{d}_w{width}"] = {"recall": round(rec_sum / n, 4), "useful_share": round(prec_sum / n, 4)}
out["guess"] = gq


# ── 3. domain profile vs cache policies ────────────────────────────────────────
def counts_of(recs):
    C = np.zeros((Ls, E))
    for r in recs:
        for a_ in range(Ls):
            np.add.at(C[a_], r.truth[:, a_].reshape(-1), 1)
    return C


def allocate(C, total, lo, hi):
    """slots per layer maximizing covered picks (greedy on marginal counts), sum = total, lo <= s <= hi"""
    srt = -np.sort(-C, axis=1)
    s = np.full(Ls, lo)
    left = total - s.sum()
    gain = srt / np.maximum(srt.sum(1, keepdims=True), 1)            # share of the layer's picks per extra slot
    import heapq
    h = [(-gain[l, s[l]], l) for l in range(Ls)]
    heapq.heapify(h)
    while left > 0 and h:
        g, l = heapq.heappop(h)
        s[l] += 1; left -= 1
        if s[l] < hi:
            heapq.heappush(h, (-gain[l, s[l]], l))
    return s


def simulate(seqs, slots, profile, pin_share):
    """seqs: list of [W, Ls, K] picks. Returns demand hit rate. Cache per layer: pinned top of profile + LRU rest."""
    hits = tot = 0
    for l in range(Ls):
        S = int(slots[l])
        P = int(round(S * pin_share))
        pinned = set(np.argsort(-profile[l])[:P].tolist()) if P else set()
        for seq in seqs:
            lru = OrderedDict()
            cap = S - P
            for w in range(seq.shape[0]):
                for e in seq[w, l].tolist():
                    tot += 1
                    if e in pinned:
                        hits += 1
                    elif e in lru:
                        hits += 1; lru.move_to_end(e)
                    elif cap > 0:
                        lru[e] = True
                        if len(lru) > cap:
                            lru.popitem(last=False)
    return hits / max(tot, 1)


Ctr = counts_of(train)
seqs = [r.truth for r in test]
uniform = np.full(Ls, a.slots)
per_layer = allocate(Ctr + 0.5, a.slots * Ls, 3 * K, E)
profiles = {"domain": Ctr}
if a.generic:
    g = json.load(open(a.generic))["layers"]
    profiles["generic"] = np.array([g.get(str(L), [0] * E) for L in layers], float)
sim = {}
for alloc_name, alloc in (("equal", uniform), ("per-layer", per_layer)):
    sim[f"lru/{alloc_name}"] = round(simulate(seqs, alloc, Ctr, 0.0), 4)
    for pname, prof in profiles.items():
        for share in (0.5, 0.75, 1.0):
            sim[f"{pname}-pin{int(share * 100)}%/{alloc_name}"] = round(simulate(seqs, alloc, prof, share), 4)
out["cache_sim_hit_rate"] = sim
out["per_layer_slots"] = {int(L): int(s) for L, s in zip(layers, per_layer)}
# how concentrated is the domain: share of each layer's test picks inside its train top-N
cov = {}
Cte = counts_of(test)
for N in (32, 64, 112, 160):
    top = np.argsort(-Ctr, axis=1)[:, :N]
    cov[N] = round(float(sum(Cte[l, top[l]].sum() for l in range(Ls)) / Cte.sum()), 4)
out["test_picks_in_train_topN"] = cov
if "generic" in profiles:
    top = np.argsort(-profiles["generic"], axis=1)[:, :a.slots]
    out["test_picks_in_generic_top_slots"] = round(float(sum(Cte[l, top[l]].sum() for l in range(Ls)) / Cte.sum()), 4)

if a.out:
    json.dump(out, open(a.out, "w"), indent=1)
show = {k: v for k, v in out.items() if k not in ("live_hit_by_layer", "per_layer_slots")}
print(json.dumps(show, indent=1))
