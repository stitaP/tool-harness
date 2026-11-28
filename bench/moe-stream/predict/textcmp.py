"""Compare answer texts of bench rows with an exact reference row (twbench jsonl): where the text first differs, and similarity.
usage: python3 textcmp.py REF.jsonl REFNAME RUNS.jsonl [NAME ...]"""
import difflib, json, sys
ref = next(json.loads(l) for l in open(sys.argv[1]) if json.loads(l)["name"] == sys.argv[2])["texts"]
rows = [json.loads(l) for l in open(sys.argv[3])]
want = sys.argv[4:]
for r in rows:
    if want and r["name"] not in want:
        continue
    out = []
    for a, b in zip(ref, r["texts"]):
        wa, wb = a.split(), b.split()
        same = next((i for i, (x, y) in enumerate(zip(wa, wb)) if x != y), min(len(wa), len(wb)))
        out.append(f"same first {same}/{len(wa)} words, sim {difflib.SequenceMatcher(None, wa, wb).ratio():.2f}")
    print(f"{r['name']:14s} {r['decode_mean']:6.2f} tok/s | " + " | ".join(out))
