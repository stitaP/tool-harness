#!/bin/zsh
# nantest.sh NAME flags...  -> starts the Flint server, sends the domain prompt once (no prompt cache), prints OK / FAIL
D=${0:A:h}; DOM=${D:h:h}/domain/analytics_domain.json
NAME=$1; shift
python3 ${D:h:h}/domain/memguard.py --log $D/logs/memguard.log -- ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 --cache-ram 0 -t 5 --moe-stream model --moe-stream-slots 112 "$@" --host 127.0.0.1 --port 8097 > $D/logs/nan-$NAME.log 2>&1 &
P=$!
until curl -s 127.0.0.1:8097/health | grep -q ok; do sleep 1; kill -0 $P 2>/dev/null || { echo "$NAME: server died"; exit; }; done
python3 - <<PY
import json,urllib.request
d=json.load(open("$DOM"))
b=json.dumps({"messages":[{"role":"system","content":d["system"]},{"role":"user","content":d["train"][0]}],"max_tokens":12,"temperature":0,"cache_prompt":False}).encode()
try:
  r=json.load(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8097/v1/chat/completions",b,{"content-type":"application/json"}),timeout=900))
  m=r["choices"][0]["message"]; print("$NAME: OK", repr((m.get("reasoning_content") or "")+(m.get("content") or ""))[:80])
except Exception as e: print("$NAME: FAIL", e)
PY
kill $P; wait $P 2>/dev/null
