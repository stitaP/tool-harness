"""Decode-speed bench for any OpenAI-compatible server (llama-server / TokenWing, moestream serve / wing).

Starts the server, warms up, runs fixed coding prompts with streaming, and measures on the client side, the same way
for every server: decode tok/s = (tokens - 1) / (time of last token - time of first token); time to first token covers
the prompt. When the server reports its own timings (llama-server), they are recorded too.

usage: python3 twbench.py NAME LOGDIR -- SERVER-COMMAND ... (no --host/--port; they are appended)
env:   TWB_PROMPTS=N (first N prompts), TWB_TOKENS=N (default 128)
Appends one JSON row to LOGDIR/tokenwing-bench.jsonl.
"""
import json, os, subprocess, sys, time, urllib.request

PORT = 8095
PROMPTS = [
    "Write a Python function that parses a CSV file into a list of dicts, with a docstring and type hints.",
    "Explain the difference between a mutex and a semaphore, then show a short C example of each.",
    "Write a TypeScript function that debounces another function, with a usage example.",
]
N = int(os.environ.get("TWB_TOKENS", 128))

name, logdir = sys.argv[1], sys.argv[2]
cmd = sys.argv[sys.argv.index("--") + 1:] + ["--host", "127.0.0.1", "--port", str(PORT)]
os.makedirs(logdir, exist_ok=True)
log_path = os.path.join(logdir, f"tw-{name}-{time.strftime('%Y%m%d-%H%M%S')}.log")
log = open(log_path, "w")
t_start = time.time()
srv = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)


def post(prompt, max_tokens=N):
    body = json.dumps({"model": "default_model", "messages": [{"role": "user", "content": prompt}], "max_tokens": max_tokens,
                       "temperature": 0, "seed": 1, "cache_prompt": False, "stream": True,
                       "stream_options": {"include_usage": True}}).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", body, {"content-type": "application/json"})
    t0 = time.time()
    times, text, server_t, usage = [], [], {}, {}
    with urllib.request.urlopen(req, timeout=3600) as r:
        for raw in r:
            line = raw.decode().strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                break
            ev = json.loads(data)
            server_t = ev.get("timings") or server_t
            usage = ev.get("usage") or usage
            for ch in ev.get("choices", []):
                d = ch.get("delta", {})
                piece = (d.get("reasoning_content") or d.get("reasoning") or "") + (d.get("content") or "")
                if piece:
                    times.append(time.time())
                    text.append(piece)
    n = usage.get("completion_tokens") or len(times)
    dec = (n - 1) / (times[-1] - times[0]) if len(times) > 1 and times[-1] > times[0] else 0.0
    return {"decode_tps": round(dec, 2), "ttft_s": round(times[0] - t0, 2) if times else None, "n": n,
            "server_decode_tps": round(server_t.get("predicted_per_second", 0), 2) or None, "text": "".join(text)}


try:
    for _ in range(3600):
        if srv.poll() is not None:
            raise SystemExit(f"server exited ({srv.returncode}); see {log_path}")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2).read()
            break
        except Exception:
            time.sleep(1)
    load_s = time.time() - t_start
    print(f"[{name}] ready after {load_s:.0f} s", flush=True)
    post("Say hi.", 16)                              # warm-up
    rows = []
    for p in PROMPTS[:int(os.environ.get("TWB_PROMPTS", len(PROMPTS)))]:
        rows.append(post(p))
        x = rows[-1]
        print(f"[{name}] decode {x['decode_tps']} tok/s (server says {x['server_decode_tps']}), first token after {x['ttft_s']} s, "
              f"{x['n']} tokens", flush=True)
    dec = [x["decode_tps"] for x in rows]
    out = {"kind": "tokenwing-bench", "method": "client-stream", "name": name, "time": time.strftime("%Y-%m-%dT%H:%M:%S"),
           "load_s": round(load_s), "decode_mean": round(sum(dec) / len(dec), 2), "decode_each": dec,
           "server_decode_each": [x["server_decode_tps"] for x in rows], "ttft_each": [x["ttft_s"] for x in rows],
           "cmd": " ".join(cmd), "log": log_path, "texts": [x["text"] for x in rows]}
    with open(os.path.join(logdir, "tokenwing-bench.jsonl"), "a") as f:
        f.write(json.dumps(out) + "\n")
    print(f"[{name}] MEAN decode {out['decode_mean']} tok/s", flush=True)
finally:
    srv.terminate()
    try:
        srv.wait(30)
    except subprocess.TimeoutExpired:
        srv.kill()
