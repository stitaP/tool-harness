#!/bin/zsh
# Start the swarm agents on their own: no Claude session needed. Each run gets its own process session (setsid), so
# closing a terminal or the Claude app does not stop it, and caffeinate keeps the Mac awake while it works.
#
#   tools/swarm-start.sh            start the web UI, the app build (portalforge … meshtalk) and pixel4a-lab
#   tools/swarm-start.sh ui         only the web UI: http://localhost:7440/swarm (live swarm view)
#   tools/swarm-start.sh build      only the app build
#   tools/swarm-start.sh pixel      only pixel4a-lab
#   tools/swarm-status.sh           what is running, card counts, last log lines
#   tools/swarm-stop.sh             stop everything this script started
#
# A run that was stopped (crash, restart, sleep) re-queues the cards it left running when it starts again.

HARNESS=~/Documents/GitHub/tool-harness
AGENT=$HARNESS/agent
APPS=~/Documents/AgenticAI/swarm-apps
RUN=$HARNESS/tools/.swarm-run          # pid files
mkdir -p $RUN

BUILD_APPS=(portalforge quilldeck framecast bazaarkart haulport harvestsky sourcemind clearseek circlenest meshtalk)
BUILD_AGENTS=minimax,kimi,mistral,laguna,glm,inkling,lightning
PIXEL_AGENTS=nemotron

running() { [[ -f $RUN/$1.pid ]] && kill -0 $(cat $RUN/$1.pid) 2>/dev/null; }

launch() {   # name, folder to run in, log file, command…
  local name=$1 dir=$2 log=$3; shift 3
  if running $name; then echo "$name is already running (pid $(cat $RUN/$name.pid))"; return; fi
  echo "--- start $(date -u +%FT%TZ) by swarm-start.sh" >> $log
  cd $dir && nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' "$@" >> $log 2>&1 < /dev/null &
  local pid=$!
  echo $pid > $RUN/$name.pid
  nohup caffeinate -i -w $pid > /dev/null 2>&1 &       # no system sleep while it runs (sleep stalls requests)
  echo "$name started: pid $pid, log $log"
}

what=${1:-all}
if [[ $what == all || $what == ui ]]; then
  launch ui $AGENT $HARNESS/tools/.swarm-run/ui.log node $AGENT/bin/harness.mjs -p swarm serve --port 7440
  echo "  web UI: http://localhost:7440/swarm"
fi
if [[ $what == all || $what == build ]]; then
  launch build $APPS $APPS/swarm-build.log node $AGENT/bin/harness.mjs -p swarm kanban swarm build $BUILD_APPS --agents $BUILD_AGENTS
fi
if [[ $what == all || $what == pixel ]]; then
  # run from the agent folder: that is where the pixel4a-lab board is found
  launch pixel $AGENT $HARNESS/examples/pixel4a-lab/swarm-run.log node $AGENT/bin/harness.mjs -p swarm kanban swarm --board pixel4a-lab --agents $PIXEL_AGENTS --no-video
fi
