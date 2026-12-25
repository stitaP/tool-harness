#!/bin/bash
# waits for the dataset, then runs the harness fine-tuning loop (Modeler expert only, separate adapters under $D/finetune)
D=/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/data/training/modeler/modeler_ds
cd /Users/prasu/Documents/GitHub/tool-harness
true
[ -s $D/sft_train.jsonl ] || { echo "dataset did not finish"; exit 1; }
exec caffeinate -i node agent/bin/harness.mjs -p swarm finetune run --data $D --doc "/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/Latest_Docs/Modeler User Guide.md" --model /Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/models/Qwen3-4B-GGUF/Qwen3-4B-Q8_0.gguf --run $D/finetune --guide "Modeler User Guide" --target=0.8 --rounds=8 --epochs=3 --rank=16 --layers=12 --maxlen=768 --agents=nemotron,kimi,step,minimax,glm
