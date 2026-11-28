#!/bin/zsh
# usage: speed.sh NAME [extra TokenWing flags]  -> decode tok/s on 3 coding prompts (twbench), Flint, best CPU settings, under memguard
H=${0:A:h}; LOG=${SPEED_LOG:-$H/../results/predict-flint-20261116/speed}
mkdir -p $LOG
NAME=$1; shift
python3 $H/twbench.py $NAME $LOG -- python3 $H/../domain/memguard.py --log $LOG/memguard.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 --cache-ram 0 -ngl 0 -t 5 \
  --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 \
  --moe-stream-timing 1 "$@" 2>&1 | grep -E "MEAN|exited"
