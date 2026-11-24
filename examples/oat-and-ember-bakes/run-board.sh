#!/bin/zsh
# Runs the approved board one ticket at a time until nothing is ready. Touch STOP to stop after the current ticket.
cd ~/Documents/AgenticAI/cookie-company
while [ ! -f STOP ]; do
  out=$(node ~/Documents/GitHub/tool-harness/agent/bin/harness.mjs -p flint kanban run 2>&1)
  echo "$(date '+%F %T') $out"
  echo "$out" | grep -q "no ready cards" && break
done
