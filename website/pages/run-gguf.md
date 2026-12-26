---
title: How to load and run a GGUF file locally with an AI agent
nav: Run a GGUF file
description: Download a GGUF model, load it with llama.cpp or a Rust inference engine, and give it a real AI agent with tools. Step-by-step commands for macOS, Windows and Linux.
---
# How to load and run a GGUF file

A GGUF file holds a language model's weights, tokenizer and settings in one file. The tool harness loads it, starts a local model server and connects an AI agent to it. Nothing leaves your computer.

## 1. Pick a file that fits

The whole model and its working memory must fit in RAM (or GPU memory). A good first choice is a 4-bit file, marked `Q4_0` or `Q4_K_M`.

| Memory | Model size to look for | Example |
|---|---|---|
| 8 GB | up to about 3 GB | Qwen3-4B-Instruct-2507 `Q4_0`, 2.4 GB |
| 16 GB | up to about 9 GB | an 8B model at `Q4_K_M` |
| 32 GB | up to about 20 GB | Qwen3-Coder-30B-A3B `Q4_K_M` |

## 2. Download it

```bash
mkdir -p ~/models
curl -L -C - -o ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf \
  https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

If the download stops, run the same command again to continue. The starter also finds any `.gguf` file you already keep in `~/models`.

## 3. Load it and start the agent

With llama.cpp:

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

With the [stitaP Rust engine](rust-inference-engine.html):

```bash
./start.sh engine setup
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf --engine rie
```

Both commands start the model server, measure its speed, connect the agent and open the chat at `http://127.0.0.1:7420`.

## 4. Or ask the file one question

This runs the model without the agent:

```bash
./start.sh engine run ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf "Explain what a GGUF file is"
```

## 5. Use the same model from other apps

While it runs, the model server speaks the OpenAI API at `http://127.0.0.1:8081/v1`:

```bash
curl http://127.0.0.1:8081/v1/chat/completions -H "content-type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

## Settings worth knowing

| Setting | What it does |
|---|---|
| `CTX=8192` | Smaller context, less memory. Example: `CTX=8192 ./start.sh --model file.gguf` |
| `KV=q4_0` | Halves the memory used by the context, with a small loss of accuracy |
| `THREADS=4` | Number of CPU threads |
| `PORT=8082` | Port of the model server |

## Common problems

| Problem | Fix |
|---|---|
| The model server stops right after starting | Not enough memory: choose a smaller file or set `CTX=8192` |
| The file is larger than your RAM | The starter refuses it, because it would run at about 1 token per second. Choose a smaller file |
| Replies are slow | Use a smaller model, close other apps, or type `/compact` in a long chat |
| The Rust engine rejects the file | Some formats, such as `IQ` quantizations, are not supported. Use `Q4_0` or `Q4_K_M`, or llama.cpp |
