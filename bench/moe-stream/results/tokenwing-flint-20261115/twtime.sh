#!/bin/zsh
# usage: twtime.sh NAME [extra flags]  - one 128-token reply with --moe-stream-timing; prints tok/s and the time split
S=/private/tmp/claude-501/-Users-prasu--claude-spares-spare-lqoAMj/020bf6b1-8a67-4155-9ba7-090da791a1c1/scratchpad
name=$1; shift
$S/twbuild/bin/llama-server -m $HOME/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 --cache-ram 0 --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 --moe-stream-timing 1 "$@" --host 127.0.0.1 --port 8096 > $S/benchlogs/time-$name.log 2>&1 &
P=$!; until curl -sf localhost:8096/health >/dev/null; do sleep 2; kill -0 $P 2>/dev/null || { tail -3 $S/benchlogs/time-$name.log; exit 1; }; done
for p in "Say hi." "Write a TypeScript function that debounces another function, with a usage example."; do curl -s localhost:8096/v1/chat/completions -H 'content-type: application/json' -d "{\"messages\":[{\"role\":\"user\",\"content\":\"$p\"}],\"max_tokens\":128,\"temperature\":0}" > $S/benchlogs/time-$name.json; done; kill $P; wait $P 2>/dev/null
python3 -c "
import json; t=json.load(open('$S/benchlogs/time-$name.json'))['timings']; w=t['moe_stream']['time_per_word']
print('$name', round(t['predicted_per_second'],2), 'tok/s |', {k: round(w[k],1) for k in ('ms_per_word','ssd_wait_ms','cpu_ms','gpu_ms','handoff_ms','rest_ms')})"
