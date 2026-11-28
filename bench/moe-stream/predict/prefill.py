"""Prompt-reading (prefill) bench for Flint on TokenWing, with the serving settings of run-flint-harness.sh.

Starts one server under memguard with extra flags, then measures, from the server's own timings:
  fresh   - a new prompt of ~N tokens (cache_prompt off): prompt tokens/s and seconds
  switch  - the agent pattern: chat A (N tokens), chat B (N tokens, different), then chat A again with one more message;
            reports how many prompt tokens the third request had to read and how long it took
usage: python3 prefill.py NAME LOGDIR [--tokens 4000] [--switch] -- EXTRA-SERVER-FLAGS ...
env:   CONV=1 sends X-Conversation-Id headers (for --cache-disk); SKIP (default 0.1) as in run-flint-harness.sh
Appends one JSON row to LOGDIR/prefill.jsonl; the memguard log gives peak wired memory.
"""
import glob, json, os, re, subprocess, sys, time, urllib.request

H = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(H, "..", "..", ".."))
PORT = 8096
args = sys.argv[1:]
extra = args[args.index("--") + 1:] if "--" in args else []
args = args[:args.index("--")] if "--" in args else args
name, logdir = args[0], args[1]
tokens = int(args[args.index("--tokens") + 1]) if "--tokens" in args else 4000
switch = "--switch" in args
edit = "--edit" in args
os.makedirs(logdir, exist_ok=True)

env = dict(os.environ)
skip = os.environ.get("SKIP", "0.1")
if skip != "0":
    env.update(MOE_STREAM_SKIP_BELOW=skip, MOE_STREAM_SKIP_CANCEL="1")
tw = os.environ.get("TWBIN", os.path.expanduser("~/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin"))
mg_log = os.path.join(logdir, f"memguard-{name}.log")
cmd = ["python3", os.path.join(H, "..", "domain", "memguard.py"), "--log", mg_log, "--",
       f"{tw}/llama-server", "-m", os.path.expanduser("~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf"),
       "-fit", "off", "-c", os.environ.get("CTX", "32768"), "-fa", "on", "-np", "1", "-ngl", "0", "-t", os.environ.get("THREADS", "8"),
       "--moe-stream-cpu-fa", "1", "--moe-stream-cpu-fuse", "1", "--moe-stream-cpu-fuse-small", "67", "--moe-stream-cpu-small-ops", "1",
       "--moe-stream-cpu-mmid-merge", "1", "--moe-stream", "model", "--moe-stream-slots", os.environ.get("SLOTS", "112"),
       "--moe-stream-ram-free", os.environ.get("RAMFREE", "512M"), "--moe-stream-io-threads", "2", "--moe-stream-gpu-layers", "0",
       "--moe-stream-policy", "decay", "--moe-stream-plan", "1", "--moe-stream-drop-stale", "1", "--moe-stream-lookahead", "2",
       "--moe-stream-overlap", "1", "--moe-stream-promote", "1", "--moe-stream-pred-shared", "1",
       "--moe-stream-correction", os.path.join(H, "..", "results", "predict-flint-20261116", "flint.correction"),
       "--jinja", "--host", "127.0.0.1", "--port", str(PORT)] + extra
if "--cache-ram" not in extra:
    cmd += ["--cache-ram", "0"]
log_path = os.path.join(logdir, f"srv-{name}-{time.strftime('%Y%m%d-%H%M%S')}.log")
srv = subprocess.Popen(cmd, stdout=open(log_path, "w"), stderr=subprocess.STDOUT, env=env)

# prompt text: the harness's own source, so it reads like the agent's real prompts (code + prose)
corpus = ""
for f in sorted(glob.glob(os.path.join(ROOT, "agent", "src", "**", "*.ts"), recursive=True)):
    corpus += open(f, encoding="utf-8", errors="ignore").read() + "\n"
def text(n_tokens, offset):
    chars = int(n_tokens * 3.3)
    return corpus[offset:offset + chars]

def post(messages, conv=None, max_tokens=1, cache=True):
    body = json.dumps({"model": "flint", "messages": messages, "max_tokens": max_tokens, "temperature": 0, "seed": 1,
                       "cache_prompt": cache}).encode()
    hdr = {"content-type": "application/json"}
    if conv and os.environ.get("CONV"):
        hdr["X-Conversation-Id"] = conv
    t0 = time.time()
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", body, hdr), timeout=7200) as r:
        j = json.loads(r.read())
    t = j.get("timings", {})
    return {"wall_s": round(time.time() - t0, 1), "prompt_n": t.get("prompt_n"), "prompt_ms": round(t.get("prompt_ms", 0)),
            "prompt_tps": round(t.get("prompt_per_second", 0), 2), "text": j["choices"][0]["message"].get("content", "")}

row = {"name": name, "time": time.strftime("%Y-%m-%dT%H:%M:%S"), "extra": " ".join(extra), "tokens": tokens}
try:
    for _ in range(1800):
        if srv.poll() is not None:
            raise SystemExit(f"server exited ({srv.returncode}); see {log_path}")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2).read(); break
        except Exception:
            time.sleep(1)
    post([{"role": "user", "content": "Say hi."}], cache=False)
    sys_msg = {"role": "system", "content": "You are a coding agent. Read the code and answer briefly."}
    if edit:
        # agent-style edit: the answer repeats most of the prompt (ngram speculation can guess it)
        src = open(os.path.join(ROOT, "agent", "src", "kanban", "doctor.ts"), encoding="utf-8").read()[:5000]
        body = json.dumps({"model": "flint", "messages": [sys_msg, {"role": "user", "content": "Return this file unchanged except: add a one-line // comment above each exported function. Output only the code.\n\n" + src}],
                           "max_tokens": 600, "temperature": 0, "seed": 1, "cache_prompt": True, "chat_template_kwargs": {"enable_thinking": False}}).encode()
        t0 = time.time()
        with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", body, {"content-type": "application/json"}), timeout=7200) as resp:
            j = json.loads(resp.read())
        t = j.get("timings", {})
        row["edit"] = {"predicted_n": t.get("predicted_n"), "decode_tps": round(t.get("predicted_per_second", 0), 2), "draft_n": t.get("draft_n"), "draft_accepted": t.get("draft_n_accepted"), "wall_s": round(time.time() - t0, 1)}
        m = j["choices"][0]["message"]; open(os.path.join(logdir, f"edit-{name}.txt"), "w").write((m.get("reasoning_content") or "") + "\n=====\n" + (m.get("content") or ""))
        print(f"[{name}] edit: {t.get('predicted_n')} tokens at {row['edit']['decode_tps']} tok/s, drafts {t.get('draft_n')} accepted {t.get('draft_n_accepted')}", flush=True)
    elif not switch:
        r = post([sys_msg, {"role": "user", "content": text(tokens, 0) + "\n\nWhat does this code do? One line."}], cache=False)
        row["fresh"] = {k: r[k] for k in ("prompt_n", "prompt_ms", "prompt_tps", "wall_s")}
        print(f"[{name}] fresh prompt: {r['prompt_n']} tokens in {r['prompt_ms']/1000:.0f} s = {r['prompt_tps']} tok/s", flush=True)
    else:
        A = [sys_msg, {"role": "user", "content": text(tokens, 0) + "\n\nWhat does this code do? One line."}]
        B = [sys_msg, {"role": "user", "content": text(tokens, 400000) + "\n\nWhat does this code do? One line."}]
        a1 = post(A, "chat-a"); b1 = post(B, "chat-b")
        A2 = A + [{"role": "assistant", "content": a1["text"] or "ok"}, {"role": "user", "content": "Name one function in it."}]
        a2 = post(A2, "chat-a")
        row["switch"] = {"a1": {k: a1[k] for k in ("prompt_n", "prompt_ms")}, "b1": {k: b1[k] for k in ("prompt_n", "prompt_ms")},
                         "a2": {k: a2[k] for k in ("prompt_n", "prompt_ms", "wall_s")}}
        print(f"[{name}] back to chat A after chat B: read {a2['prompt_n']} prompt tokens in {a2['prompt_ms']/1000:.1f} s "
              f"(first time: {a1['prompt_n']} tokens in {a1['prompt_ms']/1000:.0f} s)", flush=True)
finally:
    srv.terminate()
    try: srv.wait(60)
    except Exception: srv.kill()
    time.sleep(2)
    m = re.findall(r"peak wired ([\d.]+) GiB, lowest reclaimable ([\d.]+) GiB", open(mg_log).read()) if os.path.exists(mg_log) else []
    if m: row["peak_wired_gib"], row["low_reclaim_gib"] = float(m[-1][0]), float(m[-1][1])
    print(f"[{name}] peak wired {row.get('peak_wired_gib')} GiB, lowest reclaimable {row.get('low_reclaim_gib')} GiB", flush=True)
    open(os.path.join(logdir, "prefill.jsonl"), "a").write(json.dumps(row) + "\n")
