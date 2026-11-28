#!/usr/bin/env python3
"""Long-context decode benchmark for Flint on TokenWing (the board's real case: ~10k tokens of context).

usage: longctx.py NAME OUTDIR -- <server command ...>
Starts the server, sends one long prompt (a real source file, ~10k tokens) so the context is filled once, then three short
follow-ups on the same prefix (the slot reuses the cached prefix) with 128 reply tokens each at temperature 0.
Prints prefill tok/s, decode tok/s per reply and the mean, and saves the reply texts so configs can be compared word for word.
"""
import json, os, subprocess, sys, time, urllib.request

name, out = sys.argv[1], sys.argv[2]
cmd = sys.argv[sys.argv.index("--") + 1:]
port = int(os.environ.get("PORT", "8097"))
cmd += ["--port", str(port), "--host", "127.0.0.1"]
os.makedirs(out, exist_ok=True)
src = os.environ.get("LONGCTX_SRC", os.path.expanduser("~/Documents/AgenticAI/cookie-company/apps/console/public/app.js"))
code = open(src, encoding="utf-8", errors="ignore").read()[: int(os.environ.get("LONGCTX_CHARS", "34000"))]
log = open(os.path.join(out, f"{name}.log"), "w")
p = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)

def post(path, body, timeout=3600):
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=timeout))

try:
    t0 = time.time()
    while True:
        if p.poll() is not None:
            print(f"{name}: server exited {p.returncode}"); sys.exit(1)
        try:
            if json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2)).get("status") == "ok": break
        except Exception: pass
        time.sleep(2)
    load_s = time.time() - t0
    base = f"Here is a JavaScript file from our console app:\n\n```js\n{code}\n```\n\n"
    qs = ["Question: what does the function that renders the dashboard do? Answer in detail.",
          "Question: list every API route this file calls and what each is for.",
          "Question: how does sign-in work in this file? Explain step by step."]
    res = {"name": name, "load_s": round(load_s), "cmd": " ".join(cmd), "replies": []}
    for i, q in enumerate([qs[0]] + qs):
        r = post("/completion", {"prompt": base + q + "\nAnswer:", "n_predict": 8 if i == 0 else 128, "temperature": 0,
                                 "top_k": 1, "cache_prompt": True, "ignore_eos": True})
        t = r["timings"]
        row = {"ctx": r.get("tokens_evaluated"), "prompt_n": t["prompt_n"], "prompt_tps": round(t["prompt_per_second"], 2),
               "decode_n": t["predicted_n"], "decode_tps": round(t["predicted_per_second"], 2), "text": r["content"]}
        if i == 0: res["prefill"] = row
        else: res["replies"].append(row)
        print(f"{name}: {'prefill' if i == 0 else 'reply %d' % i}: ctx {row['ctx']} prompt {row['prompt_n']} @ {row['prompt_tps']} tok/s, "
              f"decode {row['decode_n']} @ {row['decode_tps']} tok/s", flush=True)
    d = [x["decode_tps"] for x in res["replies"]]
    res["decode_mean"] = round(sum(d) / len(d), 2)
    print(f"{name}: MEAN decode {res['decode_mean']} tok/s at ctx ~{res['replies'][0]['ctx']}, prefill {res['prefill']['prompt_tps']} tok/s, load {res['load_s']} s")
    json.dump(res, open(os.path.join(out, f"{name}.json"), "w"), indent=1)
finally:
    p.terminate()
    try: p.wait(60)
    except Exception: p.kill()
