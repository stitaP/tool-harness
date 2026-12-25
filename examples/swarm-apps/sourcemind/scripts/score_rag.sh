#!/bin/bash
# usage: score_rag.sh <runDir with varied_evalset.json> [k]   RAG (registry retrieval) + base Qwen3-4B-Q8_0, scored like score_varied.sh
set -u; SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; RUN=$1; K=${2:-5}
RIE=/Users/prasu/Documents/GitHub/Rust_Interference_engine/target/release/rie-server
"$RIE" -m $RUN/clean_model/Qwen3-4B-Q8_0.gguf --host 127.0.0.1 --port 8092 -c 4096 --kv q8_0 > "$RUN/rag_server.log" 2>&1 & P1=$!
node $SM/scripts/rag_proxy.mjs $SM/data/training/admin_guide/config_params/registry.json http://127.0.0.1:8092/v1/chat/completions 8093 "$RUN/retrieval.jsonl" $K & P2=$!
trap 'kill $P1 $P2 2>/dev/null' EXIT
for i in $(seq 1 180); do curl -sf http://127.0.0.1:8092/health >/dev/null && break; sleep 1; done
cd /Users/prasu/Documents/GitHub/tool-harness
node agent/bin/harness.mjs -p swarm finetune varied-score --run "$RUN" --endpoint http://127.0.0.1:8093/v1/chat/completions --label rag_qwen3_4b --agents=nemotron,kimi,step,minimax,glm
mv -f "$RUN/varied_eval.json" "$RUN/varied_eval_rag_qwen3_4b.json" 2>/dev/null
