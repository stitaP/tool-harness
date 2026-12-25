#!/bin/bash
# usage: score_memo.sh <runDir with varied_evalset.json and clean_model/{moe,smol}.gguf>
set -u; SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; RUN=$1
RIE=/Users/prasu/Documents/GitHub/Rust_Interference_engine/target/release/rie-server
AD=$SM/data/training/moe_experiments/sweep/run_cfgqa_r64_lr4e-4_e2/adapter.gguf
"$RIE" -m $RUN/clean_model/smol.gguf --host 127.0.0.1 --port 8094 -c 2048 --kv q8_0 --lora "$AD" > "$RUN/smol_server.log" 2>&1 & P1=$!
"$RIE" -m $RUN/clean_model/moe.gguf --host 127.0.0.1 --port 8095 -c 4096 --kv q8_0 > "$RUN/moe_server.log" 2>&1 & P2=$!
node $SM/scripts/memo_pipeline.mjs $SM/data/training/admin_guide/config_params/registry.json http://127.0.0.1:8094/v1/chat/completions http://127.0.0.1:8095/v1/chat/completions 8096 "$RUN/trace.jsonl" 4 & P3=$!
trap 'kill $P1 $P2 $P3 2>/dev/null' EXIT
for p in 8094 8095; do for i in $(seq 1 240); do curl -sf http://127.0.0.1:$p/health >/dev/null && break; sleep 1; done; done
cd /Users/prasu/Documents/GitHub/tool-harness
node agent/bin/harness.mjs -p swarm finetune varied-score --run "$RUN" --endpoint http://127.0.0.1:8096/v1/chat/completions --label memo_moe --agents=nemotron,kimi,step,minimax,glm
mv -f "$RUN/varied_eval.json" "$RUN/varied_eval_memo_moe.json" 2>/dev/null
