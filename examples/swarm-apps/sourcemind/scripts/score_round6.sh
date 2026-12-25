#!/bin/bash
# waits for the round 6 adapter, then runs the memory test (240 new recall questions) and the intelligence test (63 combination questions), one after the other
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind; T=$SM/data/training; A=$T/admin_guide/config_qa_v6/run/adapter/adapter.gguf
until grep -q "saved adapter" $T/admin_guide/config_qa_v6/run/train.log 2>/dev/null; do sleep 60; done; sleep 5
for t in memory:admin_guide/config_qa_v3/varied_evalset.json intel:admin_guide/config_qa_v3/intel/varied_evalset.json scenario:admin_guide/config_qa_v6/scenario_eval/varied_evalset.json; do
  n=${t%%:*}; e=$T/${t#*:}; D=$T/admin_guide/config_qa_v6/run_$n; mkdir -p $D/adapter; ln -sf $A $D/adapter/adapter.gguf
  bash $SM/scripts/score_cfg_round.sh $D $e > $D/launch.log 2>&1
done
echo done > $T/admin_guide/config_qa_v6/scoring.done
