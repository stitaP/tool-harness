#!/bin/zsh
# usage: stall.sh NAME [extra TokenWing flags]  -> decode tok/s plus the expert stream's hit rate, misses, MiB read and
# stall per decode token, with Flint's own serving settings (run-flint-harness.sh: new attention kernel, fused steps,
# 8 threads, SKIP=0.1 approximate unless SKIP=0). Stop the Flint server first: two servers do not fit in 16 GB.
H=${0:A:h}; LOG=${STALL_LOG:-$H/../results/stall-20261125}
mkdir -p $LOG
NAME=$1; shift
SKIP=${SKIP:-0.1}
if [ "$SKIP" != "0" ]; then export MOE_STREAM_SKIP_BELOW=$SKIP MOE_STREAM_SKIP_CANCEL=1; fi
export TWB_TOKENS=${TWB_TOKENS:-256}
python3 $H/twbench.py $NAME $LOG -- python3 $H/../domain/memguard.py --log $LOG/memguard.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c ${CTX:-32768} -fa on -np 1 --cache-ram 0 -ngl 0 -t ${THREADS:-8} \
  --moe-stream-cpu-fa 1 --moe-stream-cpu-fuse 1 --moe-stream-cpu-fuse-small 67 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1 \
  --moe-stream model --moe-stream-slots ${SLOTS:-112} --moe-stream-io-threads ${IO:-2} --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead ${LA:-2} --moe-stream-overlap 1 --moe-stream-promote 1 \
  --moe-stream-pred-shared 1 --moe-stream-correction $H/../results/predict-flint-20261116/flint.correction --jinja "$@" 2>&1 | grep -E "MEAN|exited"
L=$(ls -t $LOG/tw-$NAME-*.log | head -1)
grep -o "hit rate.*prompt token" $L | sed 1d | awk -v n=$NAME '{print "[" n "] " $0}'
