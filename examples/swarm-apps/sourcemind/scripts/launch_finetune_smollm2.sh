#!/bin/bash
# Fine-tune SmolLM2-360M-Instruct (Q4_K_M) on the Modeler-guide dataset; same evaluation questions as the other runs; target 90%.
SM=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind
D=$SM/data/training/modeler/modeler_ds
cd /Users/prasu/Documents/GitHub/tool-harness
exec caffeinate -i node agent/bin/harness.mjs -p swarm finetune run --data $D --doc "$SM/Latest_Docs/Modeler User Guide.md" --model /Users/prasu/Documents/GitHub/Rust_Trainer/target/models/smollm2-360m-instruct-q4_k_m.gguf --run $D/finetune_smollm2 --guide "Modeler User Guide" --baseline=none --trainer=$SM/data/training/moe_experiments/moefy/rust_trainer_fast --threads=4 --port=8083 --target=0.9 --rounds=8 --epochs=3 --rank=16 --layers=32 --maxlen=768 --agents=nemotron,kimi,step,minimax,glm
