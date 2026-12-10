#!/bin/zsh
# What the swarm is doing: which runs are up, cards per status on each board, and the last lines of each log.
HARNESS=~/Documents/GitHub/tool-harness
RUN=$HARNESS/tools/.swarm-run
for name in build pixel ui; do
  f=$RUN/$name.pid
  if [[ -f $f ]] && kill -0 $(cat $f) 2>/dev/null; then echo "$name: running (pid $(cat $f))"; else echo "$name: not running"; fi
done
cd $HARNESS/agent && node --input-type=module -e '
const {Runtime}=await import("./dist/runtime/runtime.js");const rt=await Runtime.create({profile:"swarm",cwd:process.cwd()});const K=rt.kanban;
for (const b of ["portalforge","pixel4a-lab"]) { const bd=K.boards.get(b); if (!bd) continue; const n={}; for (const c of K.list(undefined,bd.id)) n[c.status]=(n[c.status]||0)+1; console.log(b.padEnd(12), JSON.stringify(n)); }
process.exit(0)' 2>/dev/null
echo "--- app build log"; tail -5 ~/Documents/AgenticAI/swarm-apps/swarm-build.log | cut -c1-160
echo "--- pixel4a-lab log"; tail -3 $HARNESS/examples/pixel4a-lab/swarm-run.log | cut -c1-160
