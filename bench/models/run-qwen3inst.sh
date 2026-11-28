#!/bin/zsh
# Qwen3-30B-A3B-Instruct-2507 (Q4_K_M GGUF, 18.56 GB), same settings as Qwen3-Coder: on TokenWing, CPU build, for the model bench: OpenAI API on
# 127.0.0.1:${PORT:-8092}/v1, model "qwen3inst". Starts from Flint's tuned serving settings (run-flint-harness.sh):
# expert streaming with slots sized from the RAM budget, 0.5 GB kept free, prompt batches of 2048, disk prompt cache.
# Model-specific parts left out until measured: Flint's trained router correction file and the shared-expert guess
# (Qwen3 MoE has no shared expert). Under memguard like every local model on this 16 GB Mac.
H=${0:A:h}
BENCH=$H/../moe-stream
SKIP=${SKIP:-0.1}
if [ "$SKIP" != "0" ]; then export MOE_STREAM_SKIP_BELOW=$SKIP MOE_STREAM_SKIP_CANCEL=1; fi
exec python3 $BENCH/domain/memguard.py --log $H/results-qwen3inst-memguard.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/Qwen3-30B-A3B-Instruct-2507-Q4_K_M.gguf -fit off -c ${CTX:-32768} -fa on -np 1 --cache-ram 0 -ngl 0 -t ${THREADS:-8} \
  -ub ${UBATCH:-2048} -b ${UBATCH:-2048} \
  --cache-disk ${CACHE_DISK:-$HOME/Documents/AgenticAI/tokenwing/cache-disk-qwen3inst} --cache-disk-gb ${CACHE_DISK_GB:-8} \
  --moe-stream-cpu-fa ${CPUFA:-1} --moe-stream-cpu-fuse 1 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1 \
  --moe-stream model --moe-stream-slots ${SLOTS:-68} --moe-stream-ram-free ${RAMFREE:-512M} --moe-stream-io-threads ${IO:-2} --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead ${LA:-2} --moe-stream-overlap 1 --moe-stream-promote 1 \
  "$@" --jinja --alias qwen3inst --metrics --host 127.0.0.1 --port ${PORT:-8092}
