#!/bin/bash
# usage: sweep.sh <model.gguf> <data.jsonl> <layers> <threads> <tag> "<rank> <lr> <epochs>" ...   one trainer run per config, results in data/training/moe_experiments/sweep/results.tsv
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; T=$SM/data/training/moe_experiments/moefy/rust_trainer_fast; O=$SM/data/training/moe_experiments/sweep
M=$1; DATA=$2; LAYERS=$3; TH=$4; TAG=$5; shift 5
for cfg in "$@"; do
  set -- $cfg; R=$1; LR=$2; EP=$3; OUT=$O/run_${TAG}_r${R}_lr${LR}_e${EP}; rm -rf $OUT $OUT.ckpt
  S=$(date +%s)
  $T train --model $M --data $DATA --out $OUT --rank $R --alpha $((R*2)) --lr $LR --epochs $EP --batch 4 --max-len 768 --layers $LAYERS --heldout 0 --threads $TH > $OUT.log 2>&1
  python3 - "$OUT.log" "$TAG" $R $LR $EP $(( $(date +%s)-S )) >> $O/results.tsv <<'PY'
import sys,re,json
log,tag,r,lr,ep,sec=sys.argv[1:]
t=open(log).read(); i=t.rfind("{"); 
m=re.findall(r'"nll":\s*([0-9.]+)',t); acc=re.findall(r'"accuracy":\s*([0-9.]+)',t)
steps=re.findall(r"step\s+(\d+)/(\d+)",t); last=[float(x) for x in re.findall(r"loss ([0-9.]+)",t)][-20:]
print("\t".join([tag,r,lr,ep,"base_nll="+(m[0] if m else "?"),"tuned_nll="+(m[1] if len(m)>1 else "?"),"tuned_acc="+(acc[1] if len(acc)>1 else "?"),"train_loss_end=%.3f"%(sum(last)/max(1,len(last))),"steps="+(steps[-1][0] if steps else "?"),"sec="+sec]))
PY
done
