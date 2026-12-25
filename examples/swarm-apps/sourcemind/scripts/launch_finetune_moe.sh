#!/bin/bash
# Fine-tune the CONVERTED sparse model (64 experts, 24 used, 1536 shared neurons) for the Modeler guide; target 90% held-out.
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind
D=$SM/data/training/modeler/modeler_ds
cd /Users/prasu/Documents/GitHub/tool-harness
exec caffeinate -i node agent/bin/harness.mjs -p swarm finetune run --data $D --doc "$SM/Latest_Docs/Modeler User Guide.md" --model $SM/data/training/moe_experiments/moefy/moe_e64_u24_s1536.gguf --run $D/finetune_moe --guide "Modeler User Guide" --baseline=none --trainer=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/data/training/moe_experiments/moefy/rust_trainer_fast --threads=6 --target=0.9 --rounds=8 --epochs=3 --rank=16 --layers=24 --maxlen=768 --agents=nemotron,kimi,step,minimax,glm
