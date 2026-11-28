"""Teacher-forced top-1 agreement of a TokenWing setting with the exact model's answers (the twbench prompts).

The exact answers (a twbench row of an exact run) are fed one token at a time through llama-server's /completion with the
prompt cache, so every step is a one-token decode call (the path an approximate setting changes); at each step the server's
greedy next token is compared with the exact answer's. The exact setting itself scores ~100% (float noise aside), so
100% - agreement is what the approximation costs, independent of where a free-running answer would wander off.

usage: python3 tfagree.py NAME LOGDIR REF.jsonl REFNAME -- SERVER-COMMAND ...   (no --host/--port)
Appends one JSON row to LOGDIR/tfagree.jsonl.
"""
import json, os, subprocess, sys, time, urllib.request

PORT = 8096
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
name, logdir, ref_path, ref_name = sys.argv[1:5]
cmd = sys.argv[sys.argv.index("--") + 1:] + ["--host", "127.0.0.1", "--port", str(PORT)]
src = open(os.path.join(HERE, "twbench.py")).read()
PROMPTS = eval(src[src.index("PROMPTS = [") + len("PROMPTS = "):src.index("]", src.index("PROMPTS = [")) + 1])
ref = next(json.loads(l) for l in open(ref_path) if json.loads(l)["name"] == ref_name)["texts"]
os.makedirs(logdir, exist_ok=True)
log_path = os.path.join(logdir, f"tf-{name}-{time.strftime('%Y%m%d-%H%M%S')}.log")
srv = subprocess.Popen(cmd, stdout=open(log_path, "w"), stderr=subprocess.STDOUT)
url = f"http://127.0.0.1:{PORT}"


def post(path, body):
    req = urllib.request.Request(url + path, json.dumps(body).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=3600))


try:
    while True:
        if srv.poll() is not None:
            sys.exit(f"[{name}] server exited ({srv.returncode}); see {log_path}")
        try:
            if b"ok" in urllib.request.urlopen(url + "/health", timeout=2).read():
                break
        except Exception:
            time.sleep(1)
    agree = total = 0
    per = []
    DETAIL = int(os.environ.get("TF_DETAIL", "0"))
    misses = []
    allp = []
    t0 = time.time()
    for prompt, answer in zip(PROMPTS, ref):
        templ = post("/apply-template", {"messages": [{"role": "user", "content": prompt}]})["prompt"]
        pid = post("/tokenize", {"content": templ, "add_special": True, "parse_special": True})["tokens"]
        rid = post("/tokenize", {"content": answer, "add_special": False, "parse_special": True})["tokens"]
        a = 0
        for i, t in enumerate(rid):
            r = post("/completion", {"prompt": pid + rid[:i], "n_predict": 1, "temperature": 0, "cache_prompt": True,
                                     "return_tokens": True, "samplers": ["top_k"], "top_k": 1, **({"n_probs": 3} if DETAIL else {})})
            g = (r.get("tokens") or [None])[0]
            a += int(g == t)
            if DETAIL == 2:   # TF_DETAIL=2: every position's top candidates (compare settings' probabilities)
                import math
                allp.append([(c.get("id"), math.exp(c.get("logprob", -99))) for c in (r.get("completion_probabilities") or [{}])[0].get("top_logprobs", [])])
            if DETAIL and g != t:   # TF_DETAIL=1: each miss with the model's top candidates (a near-tie or a real change?)
                import math
                top = [(c.get("id"), round(math.exp(c.get("logprob", -99)), 4)) for c in (r.get("completion_probabilities") or [{}])[0].get("top_logprobs", [])]
                misses.append({"prompt": len(per) + 1, "i": i, "ref": t, "got": g, "top": top})
        per.append(round(a / max(1, len(rid)), 4))
        agree += a; total += len(rid)
        print(f"[{name}] prompt {len(per)}: {a}/{len(rid)} ({per[-1]:.1%})", flush=True)
    row = {"kind": "tf-agreement", "name": name, "ref": ref_name, "time": time.strftime("%FT%T"), "top1_agreement": round(agree / total, 4),
           "tokens": total, "per_prompt": per, "seconds": round(time.time() - t0), "cmd": " ".join(cmd), "log": log_path, **({"misses": misses} if DETAIL else {}), **({"probs": allp} if DETAIL == 2 else {})}
    open(os.path.join(logdir, "tfagree.jsonl"), "a").write(json.dumps(row) + "\n")
    print(f"[{name}] AGREEMENT {row['top1_agreement']:.2%} over {total} tokens", flush=True)
finally:
    srv.terminate()
    try:
        srv.wait(120)
    except subprocess.TimeoutExpired:
        srv.kill()
