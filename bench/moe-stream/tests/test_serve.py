"""`python -m moestream serve` answers OpenAI chat completions with the streamed tiny model."""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

from test_engine import model_dir  # noqa: F401  (fixture)
from tiny_tokenizer import write_tokenizer

ROOT = Path(__file__).resolve().parents[1]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def post(url, body, timeout=60):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode()


@pytest.fixture(scope="module")
def server(model_dir):
    write_tokenizer(model_dir)
    port = free_port()
    log = open(model_dir / "serve.log", "w")
    proc = subprocess.Popen(
        [sys.executable, "-m", "moestream", "serve", "--model", str(model_dir), "--capacity", "6", "--port", str(port),
         "--report-every", "0.5", "--max-tokens", "12"],
        cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "PYTHONUNBUFFERED": "1"},
    )
    url = f"http://127.0.0.1:{port}"
    for _ in range(120):
        try:
            urllib.request.urlopen(url + "/v1/models", timeout=1)
            break
        except Exception:
            if proc.poll() is not None:
                raise RuntimeError((model_dir / "serve.log").read_text())
            time.sleep(0.5)
    yield url, model_dir / "serve.log"
    proc.terminate()
    proc.wait(10)


def test_chat_completion(server):
    url, _ = server
    out = json.loads(post(url + "/v1/chat/completions", {"messages": [{"role": "user", "content": "hello"}], "max_tokens": 8, "temperature": 0}))
    assert out["choices"][0]["message"]["role"] == "assistant"
    assert out["usage"]["completion_tokens"] >= 1


def test_streaming_and_repeat_is_deterministic(server):
    url, log = server
    body = {"messages": [{"role": "user", "content": "count"}], "max_tokens": 8, "temperature": 0, "stream": True}
    a = post(url + "/v1/chat/completions", body)
    b = post(url + "/v1/chat/completions", body)
    chunks = [l for l in a.splitlines() if l.startswith("data: ") and l != "data: [DONE]"]
    assert chunks

    def text(s):
        return "".join(json.loads(l[6:])["choices"][0]["delta"].get("content") or ""
                       for l in s.splitlines() if l.startswith("data: ") and l != "data: [DONE]")
    assert text(a) == text(b)          # same answer with a warm cache: exact engine
    time.sleep(1.2)
    assert "[moestream]" in log.read_text()


def test_any_model_name_uses_the_loaded_model(server):
    url, log = server
    out = json.loads(post(url + "/v1/chat/completions", {"model": "qwen3-coder-next", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 4}))
    assert out["model"] == "qwen3-coder-next" and out["choices"]
    assert log.read_text().count("streamed model ready") == 1
