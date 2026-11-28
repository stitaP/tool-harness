#!/bin/zsh
# Oracle run on the cut Flint model (first 3 blocks: 2 dense + 1 MoE, real weights):
#   ref   = all weights in RAM (no --moe-stream)
#   exact = --moe-stream model, 16 of 256 slots (most experts are read from disk every step), no skip  -> must be bit-exact vs ref
#   lookahead/overlap variants, and approx (skip-below 0.1 + cancel)                                  -> drift is measured
# Run only when no other big model server is up (16 GB Mac). Each server runs under memguard.
H=${0:A:h}; D=${OUT:-$H/results}; mkdir -p $D
M=${MODEL:-$H/flint-cut3.tokenwing.gguf}
BIN=${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}/llama-server
G="python3 $H/../domain/memguard.py --log $D/memguard.log --"
BASE=(-m $M -fit off -c 2048 -fa on -np 1 -ngl 0 -t 4 --jinja)
STREAM=(--moe-stream model --moe-stream-slots 16 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay)
run() { local name=$1; shift; echo "== $name"; env ${=ENVV} python3 -I $H/oracle.py $D/$name.json -- ${=G} $BIN $BASE "$@" || return 1; }
ENVV= run ref
ENVV= run exact $STREAM
ENVV= run exact-plan $STREAM --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1
ENVV="MOE_STREAM_SKIP_BELOW=0.1 MOE_STREAM_SKIP_CANCEL=1" run approx $STREAM --moe-stream-plan 1 --moe-stream-lookahead 2 --moe-stream-overlap 1
for r in exact exact-plan approx; do python3 -I $H/oracle.py --compare $D/ref.json $D/$r.json | tee -a $D/compare.jsonl; done
