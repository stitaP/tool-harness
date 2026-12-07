#!/bin/zsh
# Qwen3-Coder-30B-A3B-Instruct (Q4_K_M GGUF, 18.56 GB) on TokenWing, CPU build, for the model bench: OpenAI API on
# 127.0.0.1:${PORT:-8090}/v1, model "qwen3coder". Starts from Flint's tuned serving settings (run-flint-harness.sh):
# expert streaming with slots sized from the RAM budget, 0.5 GB kept free, prompt batches of 2048, disk prompt cache.
# Model-specific parts left out until measured: Flint's trained router correction file and the shared-expert guess
# (Qwen3 MoE has no shared expert). Under memguard like every local model on this 16 GB Mac.
H=${0:A:h}
BENCH=$H/../moe-stream
SKIP=${SKIP:-0.1}
# CACHE_DISK=off: no disk prompt cache. Each save copies the whole chat state (about 2 GB at 20k tokens) into RAM and
# takes 60-80 s after every reply; on the board that pushed memguard over its floor (kill 2026-12-06 07:39).
if [ "${CACHE_DISK:-}" = off ]; then DISKCACHE=""; else
  DISKCACHE="--cache-disk ${CACHE_DISK:-$HOME/Documents/AgenticAI/tokenwing/cache-disk-qwen3coder} --cache-disk-gb ${CACHE_DISK_GB:-8}"; fi
if [ "$SKIP" != "0" ]; then export MOE_STREAM_SKIP_BELOW=$SKIP MOE_STREAM_SKIP_CANCEL=1; fi
exec python3 $BENCH/domain/memguard.py --log $H/results-qwen3coder-memguard.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf -fit off -c ${CTX:-32768} -fa on -np 1 --cache-ram 0 -ngl 0 -t ${THREADS:-8} \
  -ub ${UBATCH:-2048} -b ${UBATCH:-2048} \
  ${=DISKCACHE} \
  --moe-stream-cpu-fa ${CPUFA:-1} --moe-stream-cpu-fuse 1 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1 \
  --moe-stream model --moe-stream-slots ${SLOTS:-72} --moe-stream-ram-free ${RAMFREE:-512M} --moe-stream-io-threads ${IO:-2} --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead ${LA:-2} --moe-stream-overlap 1 --moe-stream-promote 1 \
  "$@" --jinja --alias qwen3coder --metrics --host 127.0.0.1 --port ${PORT:-8090}
