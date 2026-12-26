---
short: Pick a model file that fits and start it
title: How to load and run a GGUF file locally with an AI agent
nav: Run a GGUF file
description: Download a GGUF model and run it with one command. BuildBanyan loads the file itself and gives it a real AI agent with tools, on macOS, Windows and Linux.
---
# How to load and run a GGUF file

A GGUF file holds a language model's weights, tokenizer and settings in one file. BuildBanyan loads the file, runs it and puts an AI agent to work with it. Nothing else to install, and nothing leaves your computer.

## 1. Pick a file that fits

The whole model and its working memory must fit in your computer's memory. A good first choice is a 4-bit file, marked `Q4_0` or `Q4_K_M`.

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

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

BuildBanyan loads the model, measures its speed, connects the agent and opens the chat at `http://127.0.0.1:7420`. The very first start takes a few minutes longer, because BuildBanyan prepares itself to run model files.

While a small model works, BuildBanyan keeps its tool calls valid, so it cannot send a broken instruction or call a tool that does not exist.

## 4. Or ask the file one question

This runs the model without the agent:

```bash
./start.sh engine run ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf "Explain what a GGUF file is"
```

## 5. Use the same model from other apps

While it runs, BuildBanyan also serves the model through the OpenAI API at `http://127.0.0.1:8081/v1`:

```bash
curl http://127.0.0.1:8081/v1/chat/completions -H "content-type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

## Which models work

Llama, Qwen2.5, Qwen3, Gemma, Phi, Granite, Mistral and SmolLM models, including several mixture-of-experts models. Choose a file marked `Q4_0`, `Q4_K_M` or higher.

## Settings worth knowing

| Setting | What it does |
|---|---|
| `CTX=8192` | Smaller context, less memory. Example: `CTX=8192 ./start.sh --model file.gguf` |
| `KV=q4_0` | Halves the memory used by the context, with a small loss of accuracy |
| `THREADS=4` | Number of CPU threads |
| `PORT=8082` | Port the model answers on |

## Common problems

| Problem | Fix |
|---|---|
| The model stops right after starting | Not enough memory: choose a smaller file or set `CTX=8192` |
| The file is larger than your RAM | The starter refuses it, because it would run at about 1 token per second. Choose a smaller file |
| Replies are slow | Use a smaller model, close other apps, or type `/compact` in a long chat |
| The file is not supported | Formats such as `IQ` do not load. Use `Q4_0` or `Q4_K_M` |

Prefer llama.cpp, or want to use a graphics card? [Run the same file with llama.cpp](guides/#llama-cpp). The guide is free with an account.
