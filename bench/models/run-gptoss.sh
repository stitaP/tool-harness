#!/bin/zsh
# gpt-oss-20b (MXFP4 GGUF, 12.11 GB, its native 4-bit format) on TokenWing, CPU build, for the model bench: 127.0.0.1:${PORT:-8091}/v1, model "gptoss".
# Same starting settings as run-qwen3coder.sh; slots come from the RAM budget unless SLOTS is set.
H=${0:A:h}
BENCH=$H/../moe-stream
SKIP=${SKIP:-0}
if [ "$SKIP" != "0" ]; then export MOE_STREAM_SKIP_BELOW=$SKIP MOE_STREAM_SKIP_CANCEL=1; fi
exec python3 $BENCH/domain/memguard.py --log $H/results-gptoss-memguard.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/gpt-oss-20b-MXFP4.gguf -fit off -c ${CTX:-32768} -fa on -np 1 --cache-ram 0 -ngl 0 -t ${THREADS:-8} \
  -ub ${UBATCH:-2048} -b ${UBATCH:-2048} \
  --cache-disk ${CACHE_DISK:-$HOME/Documents/AgenticAI/tokenwing/cache-disk-gptoss} --cache-disk-gb ${CACHE_DISK_GB:-8} \
  --moe-stream-cpu-fa ${CPUFA:-1} --moe-stream-cpu-fuse 1 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1 \
  --moe-stream model --moe-stream-slots ${SLOTS:-30} --moe-stream-ram-free ${RAMFREE:-512M} --moe-stream-io-threads ${IO:-2} --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead ${LA:-2} --moe-stream-overlap 1 --moe-stream-promote 1 \
  "$@" --jinja --alias gptoss --metrics --host 127.0.0.1 --port ${PORT:-8091}
