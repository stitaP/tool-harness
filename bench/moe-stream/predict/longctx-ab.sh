#!/bin/zsh
# usage: longctx-ab.sh CONFIG...   (A B C D E) -> long-context (~10k) decode tok/s for each Flint config, one after another, under memguard
# A: today's board flags (f16 KV)                       B: A + q8_0 KV + the GQA split attention kernel (--moe-stream-cpu-fa 1)
# C: B + fused / merged CPU steps                        D: C + hot-expert keep (MOE_STREAM_HOT_KEEP=48)
# E: D with 8 threads instead of 5                      F: C with 8 threads (no hot keep)   G: C with 10 threads
# H: today's f16 KV + fused steps + 8 threads (the exact changes only)
# S: H + speculative decoding drafted from n-grams already in the context (ngram-simple; greedy check keeps the output)
# M: H + ngram-mod speculative decoding (longer copied runs)
H=${0:A:h}; OUT=${OUT:-$H/../results/longctx-$(date +%Y%m%d)}; mkdir -p $OUT
BIN=${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}
base=(-m $HOME/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 16384 -fa on -np 1 --cache-ram 0 -ngl 0
  --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1
  --moe-stream-pred-shared 1 --moe-stream-correction $H/../results/predict-flint-20261116/flint.correction --moe-stream-timing 1 --jinja)
kv=(-ctk q8_0 -ctv q8_0 --moe-stream-cpu-fa 1)
fuse=(--moe-stream-cpu-fuse 1 --moe-stream-cpu-fuse-small 67 --moe-stream-cpu-small-ops 1 --moe-stream-cpu-mmid-merge 1)
export MOE_STREAM_SKIP_BELOW=${SKIP:-0.1} MOE_STREAM_SKIP_CANCEL=1
for c in "$@"; do
  unset MOE_STREAM_HOT_KEEP
  case $c in
    A) f=($base -t 5);;
    B) f=($base -t 5 $kv);;
    C) f=($base -t 5 $kv $fuse);;
    D) f=($base -t 5 $kv $fuse); export MOE_STREAM_HOT_KEEP=${HOT:-48};;
    E) f=($base -t 8 $kv $fuse); export MOE_STREAM_HOT_KEEP=${HOT:-48};;
    F) f=($base -t 8 $kv $fuse);;
    G) f=($base -t 10 $kv $fuse);;
    H) f=($base -t 8 $fuse);;
    S) f=($base -t 8 $fuse --spec-type ngram-simple --spec-draft-n-max ${DRAFT:-8} --spec-draft-n-min 1);;
    M) f=($base -t 8 $fuse --spec-type ngram-mod --spec-draft-n-max ${DRAFT:-16});;
  esac
  python3 $H/longctx.py $c $OUT -- python3 $H/../domain/memguard.py --log $OUT/memguard.log -- $BIN/llama-server $f
done
