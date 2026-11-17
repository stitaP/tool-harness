"""Domain benchmark: a fixed set of in-domain questions sharing one system prompt, sent to an OpenAI-compatible server.

Measures, on the client side, for every question: time to first token (covers the prompt), decode tok/s, tokens; and for
the whole run: wall time and total generated tokens / wall time (the throughput all connections get together).

usage:
  python3 domain_bench.py NAME LOGDIR [options] -- SERVER-COMMAND ...     (starts the server; --host/--port appended)
  python3 domain_bench.py NAME LOGDIR --url http://127.0.0.1:8095 [options]  (server already running, e.g. the answer cache)
options:
  --set train|test|all     which questions (default all)
  --repeat N               send the set N times (a second pass shows prompt / answer caching)
  --concurrency C          C connections at once (default 1); run the server with -np C to serve them in one batch
  --cache-prompt 0|1       ask the server to reuse the shared prompt's KV state (default 1)
  --max-tokens N           per answer (default 128)
  --range START:END        a slice of the chosen questions
  --domain FILE            questions file (default analytics_domain.json next to this script)
Appends one JSON row to LOGDIR/domain-bench.jsonl.
"""
import argparse, json, os, subprocess, sys, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[1:]
server_cmd = argv[argv.index("--") + 1:] if "--" in argv else None
argv = argv[:argv.index("--")] if "--" in argv else argv
ap = argparse.ArgumentParser()
ap.add_argument("name"); ap.add_argument("logdir")
ap.add_argument("--url"); ap.add_argument("--port", type=int, default=8095)
ap.add_argument("--set", default="all", choices=["train", "test", "all"])
ap.add_argument("--repeat", type=int, default=1)
ap.add_argument("--concurrency", type=int, default=1)
ap.add_argument("--cache-prompt", type=int, default=1)
ap.add_argument("--max-tokens", type=int, default=128)
ap.add_argument("--range", default="", help="START:END slice of the chosen questions")
ap.add_argument("--domain", default=os.path.join(HERE, "analytics_domain.json"))
a = ap.parse_args(argv)
if not a.url and not server_cmd:
    sys.exit("give --url or -- SERVER-COMMAND")

dom = json.load(open(a.domain))
questions = (dom["train"] if a.set in ("train", "all") else []) + (dom["test"] if a.set in ("test", "all") else [])
if a.range:
    lo, hi = (int(x) if x else None for x in a.range.split(":"))
    questions = questions[lo:hi]
os.makedirs(a.logdir, exist_ok=True)
url = a.url or f"http://127.0.0.1:{a.port}"
srv = log_path = None
if server_cmd:
    log_path = os.path.join(a.logdir, f"domain-{a.name}-{time.strftime('%Y%m%d-%H%M%S')}.log")
    srv = subprocess.Popen(server_cmd + ["--host", "127.0.0.1", "--port", str(a.port)], stdout=open(log_path, "w"), stderr=subprocess.STDOUT)


def ask(q, max_tokens):
    body = json.dumps({"model": "default_model", "messages": [{"role": "system", "content": dom["system"]}, {"role": "user", "content": q}],
                       "max_tokens": max_tokens, "temperature": 0, "seed": 1, "cache_prompt": bool(a.cache_prompt), "stream": True,
                       "stream_options": {"include_usage": True}}).encode()
    req = urllib.request.Request(f"{url}/v1/chat/completions", body, {"content-type": "application/json"})
    t0 = time.time()
    times, text, usage, server_t, cached = [], [], {}, {}, None
    with urllib.request.urlopen(req, timeout=3600) as r:
        cached = r.headers.get("x-answer-cache")
        for raw in r:
            line = raw.decode().strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                break
            ev = json.loads(data)
            usage = ev.get("usage") or usage
            server_t = ev.get("timings") or server_t
            for ch in ev.get("choices", []):
                d = ch.get("delta", {})
                piece = (d.get("reasoning_content") or "") + (d.get("content") or "")
                if piece:
                    times.append(time.time()); text.append(piece)
    t1 = time.time()
    n = usage.get("completion_tokens") or len(times)
    dec = (n - 1) / (times[-1] - times[0]) if len(times) > 1 and times[-1] > times[0] else None
    return {"q": q, "ttft_s": round(times[0] - t0, 3) if times else None, "decode_tps": round(dec, 2) if dec else None, "n": n,
            "wall_s": round(t1 - t0, 3), "prompt_n": server_t.get("prompt_n"), "cache_n": server_t.get("cache_n"),
            "answer_cache": cached, "text": "".join(text)}


try:
    for _ in range(3600):
        if srv is not None and srv.poll() is not None:
            raise SystemExit(f"server exited ({srv.returncode}); see {log_path}")
        try:
            urllib.request.urlopen(f"{url}/health", timeout=2).read(); break
        except Exception:
            time.sleep(1)
    print(f"[{a.name}] server ready", flush=True)
    ask("Say hi.", 8) if srv is not None else None          # warm-up on a fresh server
    rows, lock = [], threading.Lock()
    t_run = time.time()
    for rep in range(a.repeat):
        def one(q, rep=rep):
            r = ask(q, a.max_tokens); r["pass"] = rep
            with lock:
                rows.append(r)
                with open(os.path.join(a.logdir, f"domain-partial-{a.name}.jsonl"), "a") as pf:   # kept if the run is cut short
                    pf.write(json.dumps(r) + "\n")
                print(f"[{a.name}] pass {rep} ttft {r['ttft_s']} s, decode {r['decode_tps']} tok/s, {r['n']} tok, "
                      f"prompt {r['prompt_n']} (cached {r['cache_n']}) {r['answer_cache'] or ''} | {r['q'][:50]}", flush=True)
        with ThreadPoolExecutor(a.concurrency) as ex:
            list(ex.map(one, questions))
    wall = time.time() - t_run
    gen = sum(r["n"] for r in rows)
    dec = [r["decode_tps"] for r in rows if r["decode_tps"]]
    ttft = [r["ttft_s"] for r in rows if r["ttft_s"] is not None]
    by_pass = {}
    for p in range(a.repeat):
        rs = [r for r in rows if r["pass"] == p]
        by_pass[p] = {"ttft_mean": round(sum(r["ttft_s"] or 0 for r in rs) / len(rs), 2),
                      "decode_mean": round(sum(r["decode_tps"] or 0 for r in rs if r["decode_tps"]) / max(1, sum(1 for r in rs if r["decode_tps"])), 2),
                      "wall_s": round(sum(r["wall_s"] for r in rs), 1)}
    out = {"kind": "domain-bench", "name": a.name, "time": time.strftime("%FT%T"), "set": a.set, "repeat": a.repeat,
           "concurrency": a.concurrency, "cache_prompt": a.cache_prompt, "max_tokens": a.max_tokens, "questions": len(questions),
           "wall_s": round(wall, 1), "generated": gen, "throughput_tps": round(gen / wall, 2),
           "decode_mean": round(sum(dec) / len(dec), 2) if dec else None, "ttft_mean": round(sum(ttft) / len(ttft), 2) if ttft else None,
           "by_pass": by_pass, "cmd": " ".join(server_cmd) if server_cmd else url, "log": log_path, "rows": rows}
    with open(os.path.join(a.logdir, "domain-bench.jsonl"), "a") as f:
        f.write(json.dumps(out) + "\n")
    print(f"[{a.name}] {gen} tokens in {wall:.0f} s = {out['throughput_tps']} tok/s overall; mean decode {out['decode_mean']} tok/s, "
          f"mean ttft {out['ttft_mean']} s; by pass {by_pass}", flush=True)
finally:
    if srv is not None:
        srv.terminate()
        try:
            srv.wait(60)
        except subprocess.TimeoutExpired:
            srv.kill()
