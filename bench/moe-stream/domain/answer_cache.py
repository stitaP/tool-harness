"""Answer cache: an OpenAI-compatible proxy that answers repeated known questions without running the model.

Sits in front of llama-server / TokenWing (or `moestream serve`). Only deterministic requests are cached
(temperature 0, n 1, no tools), so a cached answer is the answer the model would give again: the key is the
upstream model's identity + the normalized messages + max_tokens. A miss streams straight through from the model
and is stored; a hit is replayed at once (header `x-answer-cache: hit`). Identical requests that arrive while the
first one is still being answered wait for it instead of running the model twice.

Normalization is whitespace only by default (`--fold-case` also ignores letter case). There is no similarity
matching: two differently worded questions are different keys, so a cached answer is never served for a question
it was not computed for.

usage: python3 answer_cache.py --upstream http://127.0.0.1:8095 --port 8096 --store answers.jsonl [--fold-case]
admin: GET /answer-cache/stats, POST /answer-cache/clear
"""
import argparse, hashlib, json, os, re, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class AnswerCache:
    def __init__(self, upstream: str, store: str | None = None, fold_case: bool = False):
        self.upstream = upstream.rstrip("/")
        self.store = store
        self.fold_case = fold_case
        self.lock = threading.Lock()
        self.answers: dict[str, dict] = {}
        self.inflight: dict[str, threading.Event] = {}
        self.stats = {"hits": 0, "misses": 0, "waited": 0, "bypass": 0}
        self._model_id = None
        if store and os.path.exists(store):
            for line in open(store):
                try:
                    r = json.loads(line)
                    self.answers[r["key"]] = r
                except (ValueError, KeyError):
                    pass

    # ── keys ──────────────────────────────────────────────────────────────────
    def model_id(self) -> str:
        """The upstream model's identity, so answers of another model file are never served."""
        if self._model_id is None:
            try:
                with urllib.request.urlopen(f"{self.upstream}/props", timeout=10) as r:
                    p = json.load(r)
                self._model_id = str(p.get("model_path") or p.get("default_generation_settings", {}).get("model") or "")
            except Exception:
                try:
                    with urllib.request.urlopen(f"{self.upstream}/v1/models", timeout=10) as r:
                        self._model_id = json.dumps([m.get("id") for m in json.load(r).get("data", [])])
                except Exception:
                    self._model_id = ""
        return self._model_id

    def norm(self, text: str) -> str:
        t = re.sub(r"\s+", " ", text).strip()
        return t.casefold() if self.fold_case else t

    @staticmethod
    def cacheable(body: dict) -> bool:
        return (float(body.get("temperature", 1.0)) == 0.0 and int(body.get("n", 1)) == 1 and not body.get("tools")
                and not body.get("logprobs") and not body.get("response_format"))

    def key(self, body: dict) -> str:
        msgs = []
        for m in body.get("messages", []):
            c = m.get("content")
            if isinstance(c, list):        # content parts: keep text parts only; images make it uncacheable upstream of here
                c = " ".join(p.get("text", "") for p in c if p.get("type") == "text")
            msgs.append([m.get("role"), self.norm(c or "")])
        k = {"model": self.model_id(), "messages": msgs, "max_tokens": body.get("max_tokens") or body.get("max_completion_tokens"),
             "stop": body.get("stop"), "seed": body.get("seed")}
        return hashlib.sha256(json.dumps(k, sort_keys=True).encode()).hexdigest()

    # ── storage ───────────────────────────────────────────────────────────────
    def get(self, key):
        with self.lock:
            return self.answers.get(key)

    def put(self, key, question, text, usage, finish):
        r = {"key": key, "question": question, "text": text, "usage": usage, "finish_reason": finish, "time": time.strftime("%FT%T")}
        with self.lock:
            self.answers[key] = r
            if self.store:
                with open(self.store, "a") as f:
                    f.write(json.dumps(r) + "\n")

    def clear(self):
        with self.lock:
            self.answers.clear()
            if self.store and os.path.exists(self.store):
                os.remove(self.store)

    def claim(self, key):
        """(event, owner): the owner computes the answer; others wait on the event."""
        with self.lock:
            ev = self.inflight.get(key)
            if ev is not None:
                return ev, False
            ev = self.inflight[key] = threading.Event()
            return ev, True

    def release(self, key):
        with self.lock:
            ev = self.inflight.pop(key, None)
        if ev:
            ev.set()


def make_handler(cache: AnswerCache):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _json(self, code, obj, extra=None):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(b)))
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(b)

        def _passthrough(self, method, body=None):
            req = urllib.request.Request(cache.upstream + self.path, body, method=method,
                                         headers={"content-type": self.headers.get("content-type", "application/json")})
            try:
                r = urllib.request.urlopen(req, timeout=3600)
            except urllib.error.HTTPError as e:
                r = e
            data = r.read()
            self.send_response(r.status if hasattr(r, "status") else r.code)
            self.send_header("content-type", r.headers.get("content-type", "application/json"))
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/answer-cache/stats":
                with cache.lock:
                    return self._json(200, dict(cache.stats, answers=len(cache.answers)))
            self._passthrough("GET")

        def do_POST(self):
            n = int(self.headers.get("content-length", 0))
            raw = self.rfile.read(n) if n else b""
            if self.path == "/answer-cache/clear":
                cache.clear()
                return self._json(200, {"cleared": True})
            if self.path not in ("/v1/chat/completions", "/chat/completions"):
                return self._passthrough("POST", raw)
            body = json.loads(raw or b"{}")
            if not cache.cacheable(body):
                with cache.lock:
                    cache.stats["bypass"] += 1
                return self._forward(body, None)
            key = cache.key(body)
            while True:
                hit = cache.get(key)
                if hit:
                    with cache.lock:
                        cache.stats["hits"] += 1
                    return self._replay(body, hit)
                ev, owner = cache.claim(key)
                if owner:
                    break
                with cache.lock:
                    cache.stats["waited"] += 1
                ev.wait(3600)                      # the same question is being answered: use its answer
            with cache.lock:
                cache.stats["misses"] += 1
            try:
                self._forward(body, key)
            finally:
                cache.release(key)

        # a miss: the model answers; streamed through as it comes, stored when complete
        def _forward(self, body, key):
            stream = bool(body.get("stream"))
            if stream:
                body = dict(body, stream_options=dict(body.get("stream_options") or {}, include_usage=True))
            req = urllib.request.Request(cache.upstream + "/v1/chat/completions", json.dumps(body).encode(),
                                         {"content-type": "application/json"})
            try:
                r = urllib.request.urlopen(req, timeout=3600)
            except urllib.error.HTTPError as e:
                data = e.read()
                self.send_response(e.code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                return self.wfile.write(data)
            question = (body.get("messages") or [{}])[-1].get("content")
            if not stream:
                data = r.read()
                obj = json.loads(data)
                ch = (obj.get("choices") or [{}])[0]
                if key and ch.get("finish_reason") in ("stop", "length"):
                    cache.put(key, question, ch.get("message", {}).get("content") or "", obj.get("usage"), ch.get("finish_reason"))
                return self._json(200, obj, {"x-answer-cache": "miss" if key else "bypass"})
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.send_header("cache-control", "no-cache")
            self.send_header("x-answer-cache", "miss" if key else "bypass")
            self.send_header("transfer-encoding", "chunked")
            self.end_headers()
            text, usage, finish = [], None, None
            for raw in r:
                self._chunk(raw)
                line = raw.decode(errors="replace").strip()
                if line.startswith("data:") and line[5:].strip() not in ("", "[DONE]"):
                    ev = json.loads(line[5:].strip())
                    usage = ev.get("usage") or usage
                    for ch in ev.get("choices", []):
                        text.append((ch.get("delta") or {}).get("content") or "")
                        finish = ch.get("finish_reason") or finish
            self._chunk(b"")
            if key and finish in ("stop", "length"):
                cache.put(key, question, "".join(text), usage, finish)

        def _chunk(self, b):
            self.wfile.write(f"{len(b):x}\r\n".encode() + b + b"\r\n")
            self.wfile.flush()

        # a hit: the stored answer, at once
        def _replay(self, body, hit):
            created = int(time.time())
            if not body.get("stream"):
                return self._json(200, {"id": "cached-" + hit["key"][:12], "object": "chat.completion", "created": created, "model": body.get("model"),
                                        "choices": [{"index": 0, "message": {"role": "assistant", "content": hit["text"]},
                                                     "finish_reason": hit["finish_reason"]}], "usage": hit.get("usage")},
                                  {"x-answer-cache": "hit"})
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.send_header("cache-control", "no-cache")
            self.send_header("x-answer-cache", "hit")
            self.send_header("transfer-encoding", "chunked")
            self.end_headers()
            base = {"id": "cached-" + hit["key"][:12], "object": "chat.completion.chunk", "created": created, "model": body.get("model")}
            evs = [dict(base, choices=[{"index": 0, "delta": {"role": "assistant", "content": hit["text"]}, "finish_reason": None}]),
                   dict(base, choices=[{"index": 0, "delta": {}, "finish_reason": hit["finish_reason"]}])]
            if (body.get("stream_options") or {}).get("include_usage"):
                evs.append(dict(base, choices=[], usage=hit.get("usage")))
            for e in evs:
                self._chunk(f"data: {json.dumps(e)}\n\n".encode())
            self._chunk(b"data: [DONE]\n\n")
            self._chunk(b"")
    return H


def serve(upstream, port, store=None, fold_case=False, host="127.0.0.1"):
    cache = AnswerCache(upstream, store, fold_case)
    srv = ThreadingHTTPServer((host, port), make_handler(cache))
    srv.daemon_threads = True
    return srv, cache


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--upstream", required=True)
    ap.add_argument("--port", type=int, default=8096)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--store", help="JSON-lines file the answers are kept in across restarts")
    ap.add_argument("--fold-case", action="store_true")
    a = ap.parse_args()
    srv, cache = serve(a.upstream, a.port, a.store, a.fold_case, a.host)
    print(f"answer cache on http://{a.host}:{a.port} -> {a.upstream} ({len(cache.answers)} stored answers)", flush=True)
    srv.serve_forever()
