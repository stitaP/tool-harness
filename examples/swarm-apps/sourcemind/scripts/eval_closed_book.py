"""Closed-book evaluation: ask the served model the held-out questions with NO source passages and score key-fact recall.

  python3 scripts/eval_closed_book.py data/training/modeler/modeler_ds/sft_valid.jsonl --out data/training/modeler/modeler_ds/eval_before.json
  python3 scripts/eval_closed_book.py ... --endpoint http://127.0.0.1:8081/v1/chat/completions --limit 60

Run it BEFORE training (baseline) and again AFTER the new adapter is active; compare the two files with --compare.
The score is the share of "key facts" from the reference answer (numbers, identifiers such as wlserver.exe or
AS_CERT_SUBJECT, Title Case names, join symbols) that appear in the model's answer. It is a recall proxy, not a judge:
read the failures in the output file before trusting a small difference.
"""
import argparse, json, re, sys, time, urllib.request

STOP = {"null", "number", "true", "false", "yes", "no"}


def keys(ref: str) -> set[str]:
    ks = set()
    for m in re.findall(r"\b\d[\d,.]*\b", ref):
        m = m.strip(".,")
        if len(m) >= 2:
            ks.add(m)
    for m in re.findall(r"\b[A-Za-z]*[A-Z_][A-Za-z_0-9]*[A-Z_0-9][A-Za-z_0-9]*\b", ref):
        if len(m) > 2 and not m.istitle():
            ks.add(m.lower())
    for m in re.findall(r"[<>01]-[<>01]", ref):
        ks.add(m)
    for m in re.findall(r"\b[A-Z][a-z]+(?: [A-Z][a-z]+)+\b", ref):
        ks.add(m.lower())
    for m in re.findall(r"\b[\w-]+\.(?:exe|cfg|xml|pol|jsonl?|log|dll)\b", ref, re.I):
        ks.add(m.lower())
    return {k for k in ks if k.lower() not in STOP}


def ask(endpoint: str, model: str, messages: list[dict], max_tokens: int) -> str:
    body = json.dumps({"model": model, "messages": messages, "temperature": 0.0, "max_tokens": max_tokens,
                       "chat_template_kwargs": {"enable_thinking": False}}).encode()
    req = urllib.request.Request(endpoint, body, {"Content-Type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=900))["choices"][0]["message"]["content"] or ""
    return re.sub(r"<think>[\s\S]*?</think>", "", out, flags=re.I).strip()


def looping(a: str) -> bool:
    return bool(re.search(r"(.{12,}?)\1{3,}", a))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="?")
    ap.add_argument("--endpoint", default="http://127.0.0.1:8081/v1/chat/completions")
    ap.add_argument("--model", default="Qwen3-4B-Q8_0")
    ap.add_argument("--out", default="eval_closed_book.json")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--max-tokens", type=int, default=500)
    ap.add_argument("--compare", nargs=2, metavar=("BEFORE", "AFTER"))
    a = ap.parse_args()

    if a.compare:
        b, f = (json.load(open(p)) for p in a.compare)
        print(f"before: recall {b['mean_recall']}%  pass {b['pass_rate']}%  loops {b['loops']}")
        print(f"after : recall {f['mean_recall']}%  pass {f['pass_rate']}%  loops {f['loops']}")
        return
    rows = [json.loads(l) for l in open(a.data) if l.strip()]
    if a.limit:
        rows = rows[: a.limit]
    res, t0 = [], time.time()
    for i, r in enumerate(rows):
        msgs = [m for m in r["messages"] if m["role"] != "assistant"]
        ref = next(m["content"] for m in r["messages"] if m["role"] == "assistant")
        ans = ask(a.endpoint, a.model, msgs, a.max_tokens)
        ks = keys(ref)
        hit = [k for k in ks if k.lower() in ans.lower()]
        rec = round(100 * len(hit) / len(ks)) if ks else None
        res.append({"id": r["id"], "type": r.get("question_type"), "page": r.get("page_ref"), "question": msgs[-1]["content"],
                    "reference": ref, "answer": ans, "recall": rec, "missing": sorted(set(ks) - set(hit)), "loop": looping(ans)})
        print(f"[{i + 1}/{len(rows)}] recall={rec} {'LOOP' if looping(ans) else ''}", flush=True)
    scored = [x["recall"] for x in res if x["recall"] is not None]
    summ = {"n": len(res), "mean_recall": round(sum(scored) / max(1, len(scored)), 1),
            "pass_rate": round(100 * sum(1 for s in scored if s >= 70) / max(1, len(scored)), 1),
            "loops": sum(x["loop"] for x in res), "seconds": round(time.time() - t0), "results": res}
    json.dump(summ, open(a.out, "w"), indent=1)
    print(f"mean key-fact recall {summ['mean_recall']}%, pass(>=70%) {summ['pass_rate']}%, loops {summ['loops']} -> {a.out}")


if __name__ == "__main__":
    main()
