"""Record TokenWing's expert picks and guess data for a set of prompts, one recording per prompt (resumable).

Each prompt gets its own server start (so each recording holds exactly one kind of text, which the correction trainer
needs for its per-kind quality gate), run under memguard. Per recording DIR:
  DIR/            --moe-stream-record: picks, weights, RAM state, guess logits 1-4 layers ahead, timestamps
  DIR.pi.*        --moe-stream-pred-input: the vector each guess is computed from (for training a better predictor)
  DIR/rlogits.f32 MOE_STREAM_TEST_REC_RLOGITS=1: every layer's real router logits (the training target)
  DIR.answer.txt  the reply
A recording is complete when DIR/meta.json exists; complete ones are skipped.

usage: python3 record.py --prompts prompts.json --out RECDIR --model GGUF [--only a01,b03] [--tokens 256] [-- extra server flags]
env TWBIN = directory of llama-server (default ~/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin)
"""
import argparse, json, os, signal, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[1:]
extra = argv[argv.index("--") + 1:] if "--" in argv else []
argv = argv[:argv.index("--")] if "--" in argv else argv
ap = argparse.ArgumentParser()
ap.add_argument("--prompts", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--model", required=True)
ap.add_argument("--only", default="")
ap.add_argument("--tokens", type=int, default=256)
ap.add_argument("--port", type=int, default=8098)
a = ap.parse_args(argv)
twbin = os.environ.get("TWBIN", os.path.expanduser("~/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin"))
memguard = os.path.join(HERE, "..", "domain", "memguard.py")
os.makedirs(a.out, exist_ok=True)
prompts = json.load(open(a.prompts))
if a.only:
    keep = a.only.split(",")
    prompts = [p for p in prompts if any(p["name"].startswith(k) for k in keep)]
kinds = {p["name"]: p["kind"] for p in json.load(open(a.prompts))}
json.dump(kinds, open(os.path.join(a.out, "kinds.json"), "w"), indent=1)

BASE = ["-m", a.model, "-fit", "off", "-c", "8192", "-fa", "on", "-np", "1", "--cache-ram", "0", "-ngl", "0", "-t", "5",
        "--moe-stream", "model", "--moe-stream-gpu-layers", "0"]


def health(url):
    try:
        return b"ok" in urllib.request.urlopen(url + "/health", timeout=2).read()
    except Exception:
        return False


for p in prompts:
    d = os.path.join(a.out, p["name"])
    if os.path.exists(os.path.join(d, "meta.json")):
        print(f"[{p['name']}] already recorded", flush=True)
        continue
    cmd = ["python3", memguard, "--log", os.path.join(a.out, "memguard.log"), "--", os.path.join(twbin, "llama-server")] + BASE + extra + [
        "--moe-stream-record", d, "--moe-stream-record-words", str(a.tokens + 16),
        "--moe-stream-pred-input", d + ".pi", "--moe-stream-pred-input-every", "1",
        "--host", "127.0.0.1", "--port", str(a.port)]
    env = dict(os.environ, MOE_STREAM_TEST_REC_RLOGITS="1")
    log = open(d + ".server.log", "w")
    t0 = time.time()
    srv = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT, env=env)
    url = f"http://127.0.0.1:{a.port}"
    while not health(url):
        if srv.poll() is not None:
            sys.exit(f"[{p['name']}] server exited ({srv.returncode}); see {d}.server.log")
        time.sleep(1)
    body = json.dumps({"messages": p["messages"], "max_tokens": a.tokens, "temperature": 0, "seed": 1, "cache_prompt": False}).encode()
    t1 = time.time()
    r = json.load(urllib.request.urlopen(urllib.request.Request(url + "/v1/chat/completions", body, {"content-type": "application/json"}), timeout=3600))
    m = r["choices"][0]["message"]
    text = (m.get("reasoning_content") or "") + (m.get("content") or "")
    open(d + ".answer.txt", "w").write(text)
    tm = r.get("timings", {})
    srv.send_signal(signal.SIGTERM)          # the recording is written at shutdown
    try:
        srv.wait(300)
    except subprocess.TimeoutExpired:
        srv.kill(); srv.wait()
    ok = os.path.exists(os.path.join(d, "meta.json"))
    print(f"[{p['name']}] {'OK' if ok else 'INCOMPLETE'}: {r.get('usage', {}).get('completion_tokens')} words, "
          f"decode {tm.get('predicted_per_second', 0):.2f} tok/s, request {time.time() - t1:.0f} s, total {time.time() - t0:.0f} s", flush=True)
    if not ok:
        sys.exit(f"recording {d} has no meta.json; see {d}.server.log")
