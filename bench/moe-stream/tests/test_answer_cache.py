import json, os, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "domain"))
from answer_cache import serve  # noqa: E402


class FakeModel:
    """Upstream stand-in: answers 'echo: <question>' in 3 stream chunks, counts calls, can be slow."""
    def __init__(self, model_path="m1.gguf", delay=0.0):
        self.calls, self.model_path, self.delay = 0, model_path, delay
        fake = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            def log_message(self, *a): pass
            def do_GET(self):
                b = json.dumps({"model_path": fake.model_path}).encode()
                self.send_response(200); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                fake.calls += 1
                time.sleep(fake.delay)
                ans = "echo: " + body["messages"][-1]["content"]
                usage = {"completion_tokens": 3, "prompt_tokens": 5}
                if not body.get("stream"):
                    b = json.dumps({"choices": [{"message": {"role": "assistant", "content": ans}, "finish_reason": "stop"}], "usage": usage}).encode()
                    self.send_response(200); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
                    return
                self.send_response(200); self.send_header("content-type", "text/event-stream"); self.end_headers()
                parts = [ans[:3], ans[3:6], ans[6:]]
                for p in parts:
                    self.wfile.write(f"data: {json.dumps({'choices': [{'delta': {'content': p}, 'finish_reason': None}]})}\n\n".encode())
                self.wfile.write(f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}\n\n".encode())
                self.wfile.write(f"data: {json.dumps({'choices': [], 'usage': usage})}\n\n".encode())
                self.wfile.write(b"data: [DONE]\n\n")
                self.close_connection = True

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()


def start(fake, tmp_path=None, **kw):
    srv, cache = serve(fake.url, 0, str(tmp_path / "a.jsonl") if tmp_path else None, **kw)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{srv.server_address[1]}", cache


def ask(url, q, stream=False, temperature=0, system="sys"):
    body = {"messages": [{"role": "system", "content": system}, {"role": "user", "content": q}], "temperature": temperature,
            "max_tokens": 16, "stream": stream, "stream_options": {"include_usage": True}}
    req = urllib.request.Request(url + "/v1/chat/completions", json.dumps(body).encode(), {"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        tag = r.headers.get("x-answer-cache")
        if not stream:
            return json.load(r)["choices"][0]["message"]["content"], tag
        text = []
        for raw in r:
            line = raw.decode().strip()
            if line.startswith("data:") and line[5:].strip() not in ("", "[DONE]"):
                for ch in json.loads(line[5:])["choices"]:
                    text.append(ch.get("delta", {}).get("content") or "")
        return "".join(text), tag


def test_miss_then_hit_streaming_and_not(tmp_path):
    fake = FakeModel()
    url, cache = start(fake, tmp_path)
    assert ask(url, "revenue by month?", stream=True) == ("echo: revenue by month?", "miss")
    assert ask(url, "revenue by month?", stream=True) == ("echo: revenue by month?", "hit")
    assert ask(url, "revenue by month?", stream=False) == ("echo: revenue by month?", "hit")
    assert fake.calls == 1


def test_sampling_requests_are_never_cached(tmp_path):
    fake = FakeModel()
    url, _ = start(fake, tmp_path)
    ask(url, "q", temperature=0.7); ask(url, "q", temperature=0.7)
    assert fake.calls == 2


def test_whitespace_normalized_but_wording_and_system_matter(tmp_path):
    fake = FakeModel()
    url, _ = start(fake, tmp_path)
    ask(url, "net revenue last month?")
    assert ask(url, "  net   revenue last month? ")[1] == "hit"
    assert ask(url, "Net revenue last month?")[1] == "miss"             # case kept by default
    assert ask(url, "net revenue last month?", system="other")[1] == "miss"
    assert fake.calls == 3


def test_fold_case(tmp_path):
    fake = FakeModel()
    url, _ = start(fake, tmp_path, fold_case=True)
    ask(url, "Net revenue?")
    assert ask(url, "net REVENUE?")[1] == "hit"


def test_answers_persist_and_model_change_invalidates(tmp_path):
    fake = FakeModel()
    url, _ = start(fake, tmp_path)
    ask(url, "q1")
    url2, _ = start(fake, tmp_path)                                     # restart: answers come back from the store
    assert ask(url2, "q1")[1] == "hit"
    other = FakeModel(model_path="m2.gguf")
    srv, _ = serve(other.url, 0, str(tmp_path / "a.jsonl"))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    assert ask(f"http://127.0.0.1:{srv.server_address[1]}", "q1")[1] == "miss"   # another model file: not served


def test_concurrent_identical_requests_run_the_model_once(tmp_path):
    fake = FakeModel(delay=0.5)
    url, cache = start(fake, tmp_path)
    out = []
    ts = [threading.Thread(target=lambda: out.append(ask(url, "same", stream=True))) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert fake.calls == 1
    assert sorted(tag for _, tag in out) == ["hit", "hit", "hit", "miss"]
    assert all(text == "echo: same" for text, _ in out)
