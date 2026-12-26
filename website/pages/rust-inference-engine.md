---
title: Rust inference engine for GGUF models, with an OpenAI-compatible server
nav: Rust engine
description: RIE is a from-scratch Rust inference engine for GGUF models. CPU kernels for ARM and x86, an OpenAI-compatible server, valid tool calls and LoRA adapters. Built into the stitaP Tool Harness.
---
# The stitaP Rust inference engine

RIE is our own LLM inference engine, written from scratch in Rust. It loads standard GGUF files and serves them through an OpenAI-compatible API, so the harness can use it in place of llama.cpp. The source is on [GitHub](https://github.com/olapwriter-prog/Rust_Interference_engine).

## Install it from the harness

You need [Rust](https://rustup.rs) and git. The command downloads a fixed version of the source, builds it and puts the programs in `~/.stitap/engine/bin`.

```bash
./start.sh engine setup
./start.sh engine status
```

## Use it

```bash
./start.sh --model model.gguf --engine rie          # agent and web chat on the Rust engine
./start.sh engine run model.gguf "Your question"    # one answer, no agent
```

Or run the server yourself:

```bash
~/.stitap/engine/bin/rie-server -m model.gguf -c 8192 --port 8080
```

## What it does

- **Reads GGUF directly.** Llama, Qwen2.5, Qwen3, Gemma, Phi, Granite, Mistral and SmolLM families, including several mixture-of-experts models.
- **Picks the fastest CPU path at run time.** NEON, dotprod and i8mm on ARM; AVX2 on x86.
- **Keeps tool calls valid.** The server restricts the model's output to the grammar of the tools on offer, so a small model cannot produce broken JSON or an unknown tool name.
- **Uses less memory for long chats.** The context can be stored in 8-bit or 4-bit form.
- **Loads LoRA adapters.** Add `--lora adapter.gguf` to serve a [fine-tuned model](fine-tune-lora.html).

## Speed

Measured on an Apple M4 with 4 CPU threads, using `rie bench` and SmolLM2-360M-Instruct Q4_K_M: **260 tokens/s** reading a prompt and **174 tokens/s** writing. Larger models are slower. Measure your own file:

```bash
~/.stitap/engine/bin/rie bench -m model.gguf
```

## Rust engine or llama.cpp?

| | Rust engine | llama.cpp |
|---|---|---|
| Runs on | CPU by default; GPU support is an optional build | CPU and GPU |
| Context size | 16,384 tokens or the model's limit, whichever is lower | Fitted to free memory |
| Model support | The families listed above | Wider |
| Best for | Small models, valid tool calls, serving your own adapters | Large models on a GPU |

llama.cpp stays the default in the harness. Choose the Rust engine with `--engine rie`.
