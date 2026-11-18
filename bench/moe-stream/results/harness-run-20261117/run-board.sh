#!/bin/zsh
# Run the India Toy Crafts board one card at a time until nothing is ready; log each card's wall time.
cd ~/Documents/AgenticAI/sites/india-toy-crafts
H=~/Documents/GitHub/tool-harness/agent/bin/harness.mjs
L=~/Documents/GitHub/tool-harness/bench/moe-stream/results/harness-run-20261117/cards.log
while true; do
  t=$(date +%s)
  out=$(node $H -p flint kanban run 2>&1)
  echo "$(date +%H:%M:%S) $(( $(date +%s) - t ))s $out" | tee -a $L
  echo "$out" | grep -q "no ready cards" && break
  pgrep -f llama-server >/dev/null || { echo "server gone" | tee -a $L; break; }
done
