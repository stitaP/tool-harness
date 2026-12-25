#!/bin/bash
# Score one finished round of a fine-tuning run on the varied questions (same facts, different wording).
# usage: score_varied.sh <label> <base.gguf> <runDir> <round> [port]
# Starts its own rie-server (stops only that process), asks the 219 varied questions, grades with the swarm judges,
# writes <runDir>/varied_eval_<label>_r<round>.json
set -u
LABEL=$1; MODEL=$2; RUN=$3; R=$4; PORT=${5:-8090}
AD=$RUN/rounds/r$R/adapter/adapter.gguf
[ -s "$AD" ] || { echo "no adapter at $AD"; exit 1; }
RIE=/Users/prasu/Documents/GitHub/Rust_Interference_engine/target/release/rie-server
"$RIE" -m "$MODEL" --host 127.0.0.1 --port $PORT -c 4096 --kv q8_0 --lora "$AD" > "$RUN/varied_server_r$R.log" 2>&1 &
PID=$!; trap 'kill $PID 2>/dev/null' EXIT
for i in $(seq 1 180); do curl -sf http://127.0.0.1:$PORT/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:$PORT/health >/dev/null || { echo "server did not start"; exit 1; }
cd /Users/prasu/Documents/GitHub/tool-harness
node agent/bin/harness.mjs -p swarm finetune varied-score --run "$RUN" --endpoint http://127.0.0.1:$PORT/v1/chat/completions --label "${LABEL}_r$R" --agents=nemotron,kimi,step,minimax
mv -f "$RUN/varied_eval.json" "$RUN/varied_eval_${LABEL}_r$R.json" 2>/dev/null
