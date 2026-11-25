#!/bin/zsh
H=${0:A:h}; LOG=$H/../results/fa16-agree-20261124; BIN=$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin
srv=(python3 $H/../domain/memguard.py --log $LOG/memguard.log -- $BIN/llama-server
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 -ngl 0 -t 8
  --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1
  --moe-stream-pred-shared 1 --moe-stream-correction $H/../results/predict-flint-20261116/flint.correction)
for n in ${=RUNS:-old-f16-d:"" new-f16-d:"--moe-stream-cpu-fa 1"}; do
  TF_DETAIL=1 python3 $H/tfagree.py ${n%%:*} $LOG $LOG/tokenwing-bench.jsonl f32ref -- $srv ${=${n#*:}} 2>&1 | grep -E "AGREEMENT|exited"
done
