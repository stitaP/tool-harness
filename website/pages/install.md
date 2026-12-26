---
short: Three installs, then one command
title: Install BuildBanyan on macOS, Windows and Linux
nav: Install
description: Install BuildBanyan, a local AI agent, in three commands on macOS, Windows or Linux. Prerequisites, machine check, first start.
---
# Install BuildBanyan

Three installs, then one command. BuildBanyan runs AI models by itself, so there is no separate model program to set up.

## 1. Install the prerequisites

| System | Command |
|---|---|
| macOS | `brew install node git rust` |
| Windows (PowerShell) | `winget install OpenJS.NodeJS.LTS`, `winget install Git.Git`, `winget install Rustlang.Rustup` |
| Linux | Node.js 22 from [nodejs.org](https://nodejs.org/en/download), `git`, and Rust from [rustup.rs](https://rustup.rs) |

Node.js must be 20.3 or newer; 22 LTS is recommended. Rust is used once, the first time you load a model file. Skip it if you only use Ollama, LM Studio or a cloud API.

## 2. Get the code

```bash
git clone https://github.com/stitaP/buildbanyan.git
cd buildbanyan
```

The compiled agent is included, so there is nothing to build before the first start.

## 3. Check your machine

```bash
./start.sh check
```

On Windows, run `.\start.ps1 check`. Each line shows ✔ (fine), ! (optional, or needs a choice) or ✖ (must be fixed).

## 4. Give it a model and start

Use a model file on your computer. BuildBanyan loads it and runs it:

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

The first time, BuildBanyan prepares itself to run model files. That takes a few minutes and happens once.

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
| `Rust was not found` | Install Rust, open a new terminal and run the same command again |
| `port 7420 is in use` | Stop the other copy, or add `--port 7421` |
| PowerShell says scripts are disabled | `powershell -ExecutionPolicy Bypass -File .\start.ps1` |

Next: [learn to use it](getting-started.html), [run a GGUF file](run-gguf.html), or [sign up free](guides/) for the configuration reference and the full troubleshooting guide. Already use llama.cpp? [There is a guide for that](guides/#llama-cpp).
