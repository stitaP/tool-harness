#!/bin/bash
# Full run on the converted sparse Qwen3-4B with ALL config-parameter rows (8,665 train + 831 held-out scoring rows).
# usage: qwen_full.sh <threads> <tag> <extra trainer args...>   e.g. qwen_full.sh 8 experts0-7 --only-experts 0..=7
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; T=$SM/data/training/moe_experiments/moefy/rust_trainer_fast; O=$SM/data/training/moe_experiments/sweep
M=$SM/data/training/moe_experiments/moefy/moe_e64_u24_s1536.gguf; D=$O/config_qa_all.jsonl; TH=$1; TAG=$2; shift 2
OUT=$O/qwenfull_$TAG; rm -rf $OUT $OUT.ckpt; S=$(date +%s)
$T train --model $M --data $D --out $OUT --rank 64 --alpha 128 --lr 4e-4 --epochs 1 --batch 4 --max-len 512 --layers 24 --heldout 0 --threads $TH "$@" > $OUT.log 2>&1
echo "$TAG sec=$(( $(date +%s)-S )) exit=$?" >> $O/qwenfull_results.txt
