#!/bin/zsh
# usage: flint.sh NAME RECDIR|- [domain_bench options] [-- extra server flags]
TWB=${TWBIN:-$HOME/Documents/AgenticAI/tokenwing/upstream/build-cpu/bin}
R=${0:A:h}
NAME=$1; REC=$2; shift 2
BOPTS=(); while [[ $# -gt 0 && $1 != "--" ]]; do BOPTS+=$1; shift; done; [[ $1 == "--" ]] && shift
EXTRA=($@)
RECF=(); [[ $REC != "-" ]] && RECF=(--moe-stream-record $REC --moe-stream-record-words 2048)
python3 ${R:h:h}/domain/domain_bench.py $NAME $R ${BOPTS[@]} -- python3 ${R:h:h}/domain/memguard.py --log $R/logs/memguard.log -- $TWB/llama-server \
  -m ~/Documents/AgenticAI/GGUF/flint-UD-Q4_K_XL.tokenwing.gguf -fit off -c 8192 -fa on -np 1 --cache-ram 0 -ngl 0 -t 5 \
  --moe-stream model --moe-stream-slots 112 --moe-stream-io-threads 2 --moe-stream-gpu-layers 0 --moe-stream-policy decay \
  --moe-stream-plan 1 --moe-stream-drop-stale 1 --moe-stream-lookahead 2 --moe-stream-overlap 1 --moe-stream-promote 1 \
  ${RECF[@]} ${EXTRA[@]}
