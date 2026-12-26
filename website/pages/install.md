---
title: Install the stitaP Tool Harness on macOS, Windows and Linux
nav: Install
description: Install the stitaP Tool Harness, a local AI agent, in three commands on macOS, Windows or Linux. Prerequisites, machine check, first start.
---
# Install the tool harness

You need Node.js 20.3 or newer (22 LTS recommended) and git. Everything else is optional.

## 1. Install the prerequisites

| System | Command |
|---|---|
| macOS | `brew install node git llama.cpp` |
| Windows (PowerShell) | `winget install OpenJS.NodeJS.LTS`, `winget install Git.Git`, `winget install llama.cpp` |
| Linux | Node.js 22 from [nodejs.org](https://nodejs.org/en/download), `git`, and [llama.cpp](https://github.com/ggml-org/llama.cpp/releases) |

llama.cpp is only needed to run a model file on your own machine. Skip it if you use Ollama, LM Studio, a cloud API or the [stitaP Rust engine](rust-inference-engine.html).

## 2. Get the code

```bash
git clone https://github.com/stitaP/tool-harness.git
cd tool-harness
```

The compiled agent is included, so there is nothing to build before the first start.

## 3. Check your machine

```bash
./start.sh check
```

On Windows, run `.\start.ps1 check`. Each line shows ✔ (fine), ! (optional, or needs a choice) or ✖ (must be fixed).

## 4. Give it a model and start

Use a model file on your machine:

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

Or connect a model server or cloud API, then start:

```bash
./start.sh setup
./start.sh
```

The web chat opens at `http://127.0.0.1:7420`. Press Ctrl-C in the terminal to stop it.

## 5. Try a first task

Click **📁**, choose a project folder, then type:

> Create a small Express app with a /health route and a test, then run the test.

## If something fails

| Message | Fix |
|---|---|
| `Node.js is not installed` | Install Node.js, then open a new terminal |
| `llama-server not found` | Install llama.cpp, or use `--engine rie` |
| `port 7420 is in use` | Stop the other copy, or add `--port 7421` |
| PowerShell says scripts are disabled | `powershell -ExecutionPolicy Bypass -File .\start.ps1` |

Next: [run a GGUF file](run-gguf.html), or [sign up free](guides/) for the configuration reference and the full troubleshooting guide.
