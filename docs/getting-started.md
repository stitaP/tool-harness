# Getting started

This guide takes you from a fresh clone to a working agent in about ten minutes. You need a computer with macOS,
Windows or Linux, and either a model file you run yourself or access to a model server or cloud API.

- [1. Install the prerequisites](#1-install-the-prerequisites)
- [2. Get the code](#2-get-the-code)
- [3. Check your machine](#3-check-your-machine)
- [4. Choose a model](#4-choose-a-model)
- [5. Start the agent](#5-start-the-agent)
- [6. Your first tasks](#6-your-first-tasks)
- [7. Where to go next](#7-where-to-go-next)
- [8. Troubleshooting](#8-troubleshooting)

---

## 1. Install the prerequisites

| | Required | For local model files | Optional |
|---|---|---|---|
| **macOS** | `brew install node git` ([Homebrew](https://brew.sh)) | `brew install llama.cpp` | Docker Desktop, Python 3 |
| **Windows 10/11** (PowerShell) | `winget install OpenJS.NodeJS.LTS` · `winget install Git.Git` | `winget install llama.cpp` | Docker Desktop, Python 3 |
| **Linux** | Node.js 22 LTS ([nodejs.org](https://nodejs.org/en/download)) and `git` | llama.cpp: `brew install llama.cpp`, a [release build](https://github.com/ggml-org/llama.cpp/releases), or a CUDA/Vulkan build ([install-local.md §4](install-local.md#4-linux-desktop)) | Docker, Python 3 |

- **Node.js 20.3 or newer** is required; 22.13+ is recommended (it adds the built-in database used for chat search).
- **llama.cpp** is needed only if you run a `.gguf` model file on this machine. With Ollama, LM Studio or a cloud API
  you can skip it.
- **Docker** gives the agent a sandboxed terminal for unattended work. **Python 3** is used by the pip package and a
  few tools.

On Windows, reopen PowerShell after installing so the new commands are found.

## 2. Get the code

```bash
git clone https://github.com/stitaP/tool-harness.git
cd tool-harness
```

The compiled agent (`agent/dist`) is committed, so there is nothing to build before the first run. The start script
builds it again only when you change its sources.

## 3. Check your machine

```bash
./start.sh check          # macOS / Linux
.\start.ps1 check         # Windows PowerShell
```

It checks Node.js, git, the agent build, your settings folder, the configured model, llama.cpp, model files in
`~/models`, the web chat port and the optional extras. Each line is marked ✔ (fine), ! (works without it, or needs a
choice) or ✖ (must be fixed). It exits with code 1 only when a required check fails. `npm run check` does the same.

> If PowerShell refuses to run the script: `powershell -ExecutionPolicy Bypass -File .\start.ps1 check`

## 4. Choose a model

The agent needs a model to talk to. Pick one of these three options.

### Option A: a model file on this machine (private, works offline)

Download a GGUF file that fits your GPU memory (Apple unified memory or your graphics card's VRAM):

| GPU memory | Model | File size |
|---|---|---|
| 4 GB+ (or CPU only) | Qwen3-4B-Instruct-2507 Q4_0: fast, good for simple tasks | 2.4 GB |
| 12 GB+ | Qwen3-Coder-30B-A3B UD-IQ2_M: much stronger at coding | 10.8 GB |

macOS / Linux:

```bash
mkdir -p ~/models
curl -L -C - --retry 5 -o ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf \
  https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

Windows (type `curl.exe`, not `curl`):

```powershell
mkdir $HOME\models -Force
curl.exe -L -C - --retry 5 -o $HOME\models\Qwen3-4B-Instruct-2507-Q4_0.gguf `
  https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

If a download stops part-way, run the same command again: `-C -` resumes it. For the 30B model the address is
`…/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF/resolve/main/Qwen3-Coder-30B-A3B-Instruct-UD-IQ2_M.gguf`.
On a Mac, the GPU may use only about two thirds of RAM by default; for the 30B model on a 16 GB Mac, run
`sudo sysctl iogpu.wired_limit_mb=13312` once after each restart.

### Option B: a model server you already run

Ollama (`http://localhost:11434/v1`), LM Studio (`http://localhost:1234/v1`), a llama.cpp server, vLLM or LiteLLM:

```bash
./start.sh setup          # pick the server and the model name
```

### Option C: a cloud or company API

OpenAI, Anthropic, OpenRouter, NVIDIA or a company gateway that speaks the OpenAI API:

```bash
./start.sh setup          # pick the provider; the key is stored in ~/.stitap/.env, never in the repository
```

You can keep several setups side by side as **profiles** (for example one per model) and choose one with
`-p <name>`: `./start.sh -p work`. Each profile has its own settings and key file under `~/.stitap/profiles/<name>/`.

## 5. Start the agent

```bash
./start.sh                                                   # uses the model set up in step 4
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf # Option A: starts llama.cpp with this file first
```

The script runs the checks, builds the agent if its sources changed, starts the agent server and opens the web chat at
**http://127.0.0.1:7420**. With a model file it also starts llama.cpp, sizes the context to your free GPU memory and
runs a short speed test. If no model is answering, it lists the model files it found and offers the setup wizard.

Leave the terminal open while you work; **Ctrl-C** stops everything. Run the same command again to restart.

| Option | Meaning |
|---|---|
| `--no-open` | Do not open a browser (servers; connect with `ssh -N -L 7420:127.0.0.1:7420 user@server`) |
| `--port <n>` | Web chat port (default 7420) |
| `-p <name>` | Use a profile |
| `STITAP_ROOT=<folder>` | Keep settings, chats, memory and skills somewhere other than `~/.stitap` |
| `PROFILE=standard` | With `--model`: give the model every tool (for stronger models; the default `slm` set suits small ones) |

Other ways in, from the same folder:

```bash
./start.sh chat                                   # terminal chat
node agent/bin/harness.mjs -q "list the files here and say what this project does"   # one task, then exit
./start.sh doctor                                 # the agent's own diagnosis: model, tool calling, browser
```

`cd agent && npm link` once gives you a global `harness` command. Running as a service, Windows and Linux details and
all launcher settings are in [install-local.md](install-local.md).

## 6. Your first tasks

1. In the web chat, click **📁** and choose a project folder. The agent reads and writes files there.
2. Ask for something small and checkable:
   `Create a small Express app with a /health route and a test, then run the test`.
3. For longer work, state what "done" means and let it keep going: `/goal the test suite passes on a clean checkout`.
4. Try a tool from the Tool Store: `EMI on ₹5 lakh at 12% for 3 years`.
5. Build a whole project from a design document, card by card (see [project-builder.md](project-builder.md)):

   ```bash
   node agent/bin/harness.mjs kanban design docs/my-app-spec.md --project ~/work/my-app
   node agent/bin/harness.mjs kanban approve "<board name>"
   node agent/bin/harness.mjs kanban run
   ```

Useful chat commands: `/help`, `/goal`, `/compact` (free up context), `/cwd <folder>`, `/schedule in 2h | <task>`,
`/stop`.

## 7. Where to go next

| I want to… | Read |
|---|---|
| Learn everything the agent can do: commands, tools, memory, skills, safety | [agent-runtime.md](agent-runtime.md) |
| Build an app from a design document on a kanban board | [project-builder.md](project-builder.md) |
| Build a website, store, CMS or lending portal | [site-templates.md](site-templates.md) |
| Run unattended: schedules, Telegram/Discord/Slack, webhooks | [agent-runtime.md §4–5](agent-runtime.md#4-automation) |
| Use the agent from Claude Desktop, Cursor or VS Code (MCP), or from any OpenAI client | [agent-runtime.md §5](agent-runtime.md#5-integrations) |
| Install on a server, as a service, or with a GPU | [install-local.md](install-local.md) |
| Install with Python only (`pip install stitap-harness`) | [python/README.md](../python/README.md) |
| See every document | [docs/README.md](README.md) |

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `Node.js is not installed` | Install it (step 1), then open a new terminal |
| `./start.sh: Permission denied` | `chmod +x start.sh`, or run `sh start.sh` |
| PowerShell: "running scripts is disabled" | `powershell -ExecutionPolicy Bypass -File .\start.ps1` |
| `port 7420 is in use` | Another copy is running: stop it with Ctrl-C in its terminal, or use `--port 7421` |
| `configured: … — no answer` | The model server is not running: start Ollama / LM Studio, or run `./start.sh setup` |
| `key … not set` | Run `./start.sh setup` again, or `node agent/bin/harness.mjs secret set <NAME> <value>` |
| `llama-server not found` | Install llama.cpp (step 1) or set `LLAMA_SERVER` to the full path of `llama-server` |
| The model server stops right after starting | Not enough GPU memory: use the smaller model or close other apps |
| `agent build failed` | Run `npm install` and `npm run agent:build` and read the first error |
| Replies are very slow | Use the smaller model, or `/compact` long chats; the **Model stats** panel shows speed and context use |

More: [agent/README.md › Troubleshooting](../agent/README.md#troubleshooting) and [install-local.md §8](install-local.md#8-troubleshooting).
