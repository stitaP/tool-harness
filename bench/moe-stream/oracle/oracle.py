#!/usr/bin/env python3
"""Bit-exact oracle: teacher-force fixed texts through a llama-server and record the top-50 log-probs at every step.

usage: python3 -I oracle.py OUT.json -- SERVER-COMMAND ...      (no --host/--port; port 8097)
       python3 -I oracle.py --compare REF.json RUN.json          (prints exact steps, max |d logprob|, top-1 agreement)

Every step is a /completion call with the prompt cache on, so step 0 is a prompt (prefill) call and every later step a
one-token decode call: both TokenWing paths are checked. The server prints log-probs with full float precision, so two runs
whose logits are bit-identical give identical numbers.
"""
import json, os, subprocess, sys, time, urllib.request

TEXTS = [
    "Channapatna toys are lacquered wooden toys from Karnataka, turned on a lathe and coloured with vegetable dyes.",
    "def fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\n\nprint([fib(i) for i in range(10)])",
    "The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs. 1, 2, 3, 5, 8, 13, 21, 34",
]
PORT = 8097


def compare(a_path, b_path):
    A, B = json.load(open(a_path)), json.load(open(b_path))
    steps = exact = top1 = 0
    worst = 0.0
    for ta, tb in zip(A["texts"], B["texts"]):
        for i, (sa, sb) in enumerate(zip(ta, tb)):
            steps += 1
            da, db = dict(map(tuple, sa)), dict(map(tuple, sb))
            exact += int(sa == sb)
            top1 += int(sa[0][0] == sb[0][0])
            common = set(da) & set(db)
            d = max((abs(da[k] - db[k]) for k in common), default=float("inf"))
            worst = max(worst, d)
    print(json.dumps({"ref": A["name"], "run": B["name"], "steps": steps, "bit_exact_steps": exact,
                      "bit_exact": exact == steps, "max_abs_dlogprob": worst, "top1_agreement": round(top1 / steps, 4)}))
    return exact == steps


if sys.argv[1] == "--compare":
    sys.exit(0 if compare(sys.argv[2], sys.argv[3]) else 1)

out = sys.argv[1]
cmd = sys.argv[sys.argv.index("--") + 1:] + ["--host", "127.0.0.1", "--port", str(PORT)]
log = out + ".server.log"
srv = subprocess.Popen(cmd, stdout=open(log, "w"), stderr=subprocess.STDOUT)
url = f"http://127.0.0.1:{PORT}"


def post(path, body):
    req = urllib.request.Request(url + path, json.dumps(body).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=3600))


try:
    while True:
        if srv.poll() is not None:
            sys.exit(f"server exited ({srv.returncode}); see {log}")
        try:
            if b"ok" in urllib.request.urlopen(url + "/health", timeout=2).read():
                break
        except Exception:
            time.sleep(1)
    res = []
    for text in TEXTS:
        ids = post("/tokenize", {"content": text, "add_special": True})["tokens"]
        steps = []
        for i in range(4, len(ids)):
            r = post("/completion", {"prompt": ids[:i], "n_predict": 1, "temperature": 0, "cache_prompt": True,
                                     "n_probs": 50, "post_sampling_probs": False, "samplers": ["top_k"], "top_k": 1})
            top = r["completion_probabilities"][0]["top_logprobs"]
            steps.append([[t["id"], t["logprob"]] for t in top])
        res.append(steps)
        print(f"text {len(res)}: {len(steps)} steps", flush=True)
    json.dump({"name": os.path.basename(out), "cmd": " ".join(cmd), "texts": res}, open(out, "w"))
finally:
    srv.terminate()
    try:
        srv.wait(30)
    except Exception:
        srv.kill()
