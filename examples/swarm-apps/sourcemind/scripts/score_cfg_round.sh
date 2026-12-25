#!/bin/bash
# usage: score_cfg_round.sh <run dir containing adapter/adapter.gguf>   scores the 779 held-out config questions closed-book
set -u; RUN=$1; SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind
mkdir -p $RUN/score/rounds/r1/adapter; ln -sf $RUN/adapter/adapter.gguf $RUN/score/rounds/r1/adapter/adapter.gguf
cp "${2:-$SM/data/training/admin_guide/config_qa/varied_evalset.json}" $RUN/score/varied_evalset.json
bash $SM/scripts/score_varied.sh cfg_v2 /Users/prasu/Documents/GitHub/Rust_Trainer/target/models/smollm2-360m-instruct-q4_k_m.gguf $RUN/score 1 8091 > $RUN/score/score.log 2>&1
