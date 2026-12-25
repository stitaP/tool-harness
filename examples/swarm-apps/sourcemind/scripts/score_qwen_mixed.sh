#!/bin/bash
# scores the mixed-training adapter on all held-out sets, one after the other; each set has its own run dir with the adapter linked in
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; O=$SM/data/training/moe_experiments/qwen_mixed_eval
M=$SM/data/training/moe_experiments/moefy/moe_e64_u24_s1536.gguf; P=8097
for n in config_memory config_intel modeler ascs; do
  echo "== $n $(date)" >> $O/score_all.log
  bash $SM/scripts/score_varied.sh qmix $M $O/$n 1 $P > $O/$n/score.log 2>&1
  echo "== $n done $(date)" >> $O/score_all.log
done
echo finished >> $O/score_all.log
