#!/bin/zsh
# Flint 40B (UD-Q4_K_XL GGUF) on TokenWing, CPU build, for the Tool Harness agent: OpenAI API on 127.0.0.1:${PORT:-8080}/v1, model "flint".
# Approximate decode at the near-lossless setting (skip 0.1 + cancel: ~15 tok/s, 95.0% vs 96.6% exact agreement);
# SKIP=0 for exact. Uses the grouped f16 attention kernel (--moe-stream-cpu-fa 1, f16 KV) with fused CPU steps and 8 threads:
# exact decode at 10k context 7.45 -> 9.68 tok/s (cpu-steps/README.md). Keeps 0.5 GB free instead of 1.5 GB, so the 112 expert
# slots per layer stay on instead of being given back request by request (13.4 -> 15.4 tok/s; results/stall-20261125).
# 2026-11-26 (results/prefill-20261126): prompt batches of 2048 read a fresh prompt at 32.5 instead of 22.8 tok/s with all 112
# slots kept (4096 gave 35.6 but made the guard give back 5 slots per layer); --cache-disk saves each chat's state, and the harness
# sends X-Conversation-Id, so going back to a chat after another reads 9 tokens in 1.5 s instead of 2,643 in 86 s. Thinking is capped at THINK_BUDGET tokens (default 1024): uncapped, Flint reasoned 6000 tokens on a planning prompt. Runs under memguard (kills the server above 12.5 GiB wired; see results/approx-flint-20261116/README.md).
H=${0:A:h}
SKIP=${SKIP:-0.1}
if [ "$SKIP" != "0" ]; then export MOE_STREAM_SKIP_BELOW=$SKIP MOE_STREAM_SKIP_CANCEL=1; fi
# SPEC=1: ngram speculation (+~33% on copy-heavy edits, but answers differ slightly from plain decoding; results/prefill-20261126)
SPECARGS=(); [ "${SPEC:-0}" = "1" ] && SPECARGS=(--spec-type ngram-simple --spec-ngram-simple-size-n 6 --spec-ngram-simple-size-m 8 --spec-draft-n-max 8)
exec python3 $H/domain/memguard.py --log $H/results/approx-flint-20261116/memguard-harness.log -- \
  ${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server \
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c ${CTX:-32768} -fa on -np 1 --cache-ram 0 -ngl 0 -t ${THREADS:-8} -ub ${UBATCH:-2048} -b ${UBATCH:-2048} \
  --cache-disk ${CACHE_DISK:-$HOME/Documents/AgenticAI/tokenwing/cache-disk} --cache-disk-gb ${CACHE_DISK_GB:-12} \
  --moe-stream-cpu-fa 1 --moe-stream-cpu-fuse 1 --moe-stream-cpu-fuse-small 67 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1 \
  --moe-stream model --moe-stream-slots 112 --moe-stream-ram-free ${RAMFREE:-512M} --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 \
  --moe-stream-pred-shared 1 --moe-stream-correction $H/results/predict-flint-20261116/flint.correction \
  --reasoning-budget ${THINK_BUDGET:-1024} --reasoning-budget-message "Enough thinking; now give the answer." \
  "${SPECARGS[@]}" --jinja --alias flint --metrics --host 127.0.0.1 --port ${PORT:-8080}
