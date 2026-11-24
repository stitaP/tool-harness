#!/bin/zsh
# Start Flint on TokenWing for the cookie board. Saves the previous server log first, so a restart never erases it.
cd ~/Documents/AgenticAI/cookie-company
mkdir -p logs
[ -s flint-server.log ] && cp flint-server.log "logs/flint-server-$(date +%Y%m%d-%H%M%S).log"
exec zsh ~/Documents/GitHub/tool-harness/bench/moe-stream/run-flint-harness.sh > flint-server.log 2>&1
