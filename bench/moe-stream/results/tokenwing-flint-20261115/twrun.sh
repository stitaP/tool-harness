#!/bin/zsh
# usage: twrun.sh NAME [extra flags...]  - TokenWing baseline (80 slots, look-ahead 2) plus extra flags
S=/private/tmp/claude-501/-Users-prasu--claude-spares-spare-lqoAMj/020bf6b1-8a67-4155-9ba7-090da791a1c1/scratchpad
name=$1; shift
python3 -I $S/twbench.py $name $S/benchlogs -- $S/twbuild/bin/llama-server -m $HOME/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 -t 4 --cache-ram 0 -ngl ${NGL:-99} --moe-stream model --moe-stream-slots 80 --moe-stream-gpu-layers 0 --moe-stream-policy decay --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 "$@" 2>&1 | grep -E "MEAN|exited"
f=$(ls -t $S/benchlogs/tw-$name-* | head -1)
grep -E "O_DIRECT|moe stream: 47" $f | sed -E 's/.*(O_DIRECT|hit rate)/\1/' | cut -c1-140 | tail -3
