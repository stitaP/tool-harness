#!/bin/zsh
# The local agent (Qwen3-Coder-30B-A3B Q4_K_M on TokenWing, serve it first with run-qwen3coder.sh) works the pixel4a-local
# board, one card at a time. Touch STOP in the project folder to stop after the current card.
cd ~/Documents/GitHub/tool-harness/examples/pixel4a-lab
while [ ! -f STOP ]; do
  out=$(node ~/Documents/GitHub/tool-harness/agent/bin/harness.mjs -p bench-qwen3coder kanban run 2>&1)
  echo "$(date '+%F %T') $out" | tail -20
  echo "$out" | grep -q "no ready cards" && break
done
