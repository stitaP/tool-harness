#!/bin/zsh
H=${0:A:h}; LOG=$H/../results/fa16-agree-20261124; BIN=$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin
export GGML_FA_F16_GQA_CHECK=1 TWB_PROMPTS=1 TWB_TOKENS=8
python3 $H/twbench.py check $LOG/check -- python3 $H/../domain/memguard.py --log $LOG/memguard.log -- $BIN/llama-server \
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 -ngl 0 -t 8 \
  --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 \
  --moe-stream-pred-shared 1 --moe-stream-correction $H/../results/predict-flint-20261116/flint.correction ${=EXTRA} | tail -1
