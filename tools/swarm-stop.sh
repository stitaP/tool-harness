#!/bin/zsh
# Stop the swarm runs started by tools/swarm-start.sh. Cards left running are re-queued at the next start.
#   tools/swarm-stop.sh          stop everything (build, pixel4a-lab, web UI)
#   tools/swarm-stop.sh ui       only the web UI
#   tools/swarm-stop.sh build    only the app build
#   tools/swarm-stop.sh pixel    only pixel4a-lab
RUN=~/Documents/GitHub/tool-harness/tools/.swarm-run
for name in ${1:-build pixel ui}; do
  f=$RUN/$name.pid
  if [[ -f $f ]] && kill -0 $(cat $f) 2>/dev/null; then
    pid=$(cat $f); kill -TERM -$pid 2>/dev/null || kill -TERM $pid   # the whole process group: workers and their servers
    for i in {1..20}; do kill -0 $pid 2>/dev/null || break; sleep 1; done
    kill -0 $pid 2>/dev/null && kill -KILL -$pid 2>/dev/null
    echo "$name stopped (pid $pid)"
  else
    echo "$name is not running"
  fi
  rm -f $f
done
