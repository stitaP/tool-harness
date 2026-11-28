#!/usr/bin/env python3
"""Profile Flint decode on TokenWing: start the server (H flags + extra), fill a context, then sample the server's stacks
with macOS `sample` while it writes 256 tokens.  usage: prof.py OUTDIR [extra server flags...]"""
import json, os, subprocess, sys, threading, time, urllib.request
out = sys.argv[1]; extra = sys.argv[2:]; os.makedirs(out, exist_ok=True)
H = os.path.expanduser("~/Documents/GitHub/tool-harness/bench/moe-stream")
BIN = os.environ.get("TWBIN", os.path.expanduser("~/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin"))
port = 8098
cmd = ["python3", f"{H}/domain/memguard.py", "--log", f"{out}/memguard.log", "--", f"{BIN}/llama-server",
  "-m", os.path.expanduser("~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf"), "-fit", "off", "-c", "16384", "-fa", "on",
  "-np", "1", "--cache-ram", "0", "-ngl", "0", "--moe-stream", "model", "--moe-stream-slots", "112", "--moe-stream-io-threads", "2",
  "--moe-stream-gpu-layers", "0", "--moe-stream-policy", "decay", "--moe-stream-plan", "1", "--moe-stream-drop-stale", "1",
  "--moe-stream-lookahead", "2", "--moe-stream-overlap", "1", "--moe-stream-promote", "1", "--moe-stream-pred-shared", "1",
  "--moe-stream-correction", f"{H}/results/predict-flint-20261116/flint.correction", "--moe-stream-timing", "1", "--jinja",
  "-t", os.environ.get("THREADS", "8"), "--moe-stream-cpu-fuse", "1", "--moe-stream-cpu-fuse-small", "67", "--moe-stream-cpu-small-ops", "1",
  "--moe-stream-cpu-mmid-merge", "1", "--slot-save-path", os.path.expanduser("~/Documents/AgenticAI/tokenwing/slots"), *extra, "--port", str(port), "--host", "127.0.0.1"]
env = dict(os.environ, MOE_STREAM_SKIP_BELOW=os.environ.get("SKIP", "0"), MOE_STREAM_SKIP_CANCEL="1")
log = open(f"{out}/server.log", "w"); p = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT, env=env)
def post(body):
    r = urllib.request.Request(f"http://127.0.0.1:{port}/completion", json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=7200))
try:
    while True:
        if p.poll() is not None: print("server exited", p.returncode); sys.exit(1)
        try:
            if json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2)).get("status") == "ok": break
        except Exception: pass
        time.sleep(2)
    code = open(os.path.expanduser("~/Documents/AgenticAI/cookie-company/apps/console/public/app.js")).read()[: int(os.environ.get("CHARS", "34000"))]
    base = f"Here is a JavaScript file from our console app:\n\n```js\n{code}\n```\n\nQuestion: what does the function that renders the dashboard do? Answer in detail.\nAnswer:"
    os.makedirs(os.path.expanduser("~/Documents/AgenticAI/tokenwing/slots"), exist_ok=True)
    slot = f"ctx{len(code)}.bin"
    def slots(action):
        r = urllib.request.Request(f"http://127.0.0.1:{port}/slots/0?action={action}", json.dumps({"filename": slot}).encode(), {"Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(r, timeout=3600))
    restored = False
    if os.path.exists(os.path.expanduser(f"~/Documents/AgenticAI/tokenwing/slots/{slot}")):
        try: slots("restore"); restored = True
        except Exception as e: print("restore failed:", e)
    t0 = time.time()
    post({"prompt": base, "n_predict": 4, "temperature": 0, "top_k": 1, "cache_prompt": True})
    print(f"context ready in {time.time()-t0:.0f} s ({'restored' if restored else 'prefilled'})", flush=True)
    if not restored: slots("save")
    res = {}
    t = threading.Thread(target=lambda: res.update(post({"prompt": base, "n_predict": int(os.environ.get("NPRED", "256")), "temperature": 0, "top_k": 1, "cache_prompt": True, "ignore_eos": True})))
    t.start(); time.sleep(3)
    pid = subprocess.run(["pgrep", "-n", "llama-server"], capture_output=True, text=True).stdout.strip()
    if os.environ.get("SAMPLE", "1") == "1":
        subprocess.run(["sample", pid, os.environ.get("SECS", "20"), "1", "-file", f"{out}/sample.txt"], capture_output=True)
    t.join()
    tm = res["timings"]; print(f"decode {tm['predicted_n']} @ {tm['predicted_per_second']:.2f} tok/s ({tm['predicted_ms']/tm['predicted_n']:.1f} ms/tok)")
    json.dump({"text": res["content"], "tps": tm["predicted_per_second"]}, open(f"{out}/reply.json", "w"))
finally:
    p.terminate()
    try: p.wait(60)
    except Exception: p.kill()
