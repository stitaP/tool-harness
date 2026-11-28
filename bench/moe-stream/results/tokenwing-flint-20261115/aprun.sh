#!/bin/zsh
# usage: aprun.sh NAME [moestream serve flags...]  - wing.py serve on MLX Flint through twbench
S=/private/tmp/claude-501/-Users-prasu--claude-spares-spare-lqoAMj/020bf6b1-8a67-4155-9ba7-090da791a1c1/scratchpad
name=$1; shift
cd /Users/prasu/Documents/GitHub/tool-harness/bench/moe-stream
python3 -I $S/twbench.py $name $S/benchlogs -- env PYTHONPATH=$PWD $S/venv-flint/bin/python -m moestream serve --model $HOME/Documents/AgenticAI/MLX/Flint-40B-A2.5B-abliterated-MLX-4bit --report-every 15 "$@" 2>&1 | grep -E "MEAN|exited|decode "
f=$(ls -t $S/benchlogs/tw-$name-* | head -1)
grep "\[moestream\]" $f | tail -1 | cut -c1-400
grep -iE "Traceback|Error" $f | head -3
