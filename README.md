# BuildBanyan: a swarm of AI agents that builds your project

**Chatbots tell you how to do the work. This one does it.**

Describe what you want in plain words. BuildBanyan plans it, builds it, tests it and fixes its own mistakes. It
runs on your laptop or on your own server, with your own AI models, online ones, or both.

**[Visit the website](https://stitap.github.io/buildbanyan/)** ·
**[Install it](https://stitap.github.io/buildbanyan/install.html)** ·
**[Read the guides, free with an account](https://stitap.github.io/buildbanyan/guides/)** ·
**[Questions and answers](https://stitap.github.io/buildbanyan/faq.html)**

## Why people choose it

- **It finishes the job.** Give it a goal, and it keeps working until the goal is met.
- **It checks its own work.** When an AI says "done", BuildBanyan tests the result. If the test fails, the work goes back.
- **It stays on your computer.** With a local model, your files and questions stay with you unless you ask it to use an
  online service.
- **It gets more from small, free models.** BuildBanyan guides them, corrects their mistakes and checks their results, so
  an ordinary computer can do useful work.
- **You stay in charge.** It asks before doing anything risky, and you can undo its changes.
- **It works your way.** Use it on Mac, Windows or Linux, with a free local model or the AI service you already pay for.

## What it can do for you

| You want to… | BuildBanyan… |
|---|---|
| **Turn an idea into an app** | Reads your description, makes a plan for you to approve, then builds it piece by piece |
| **Get more done at once** | Puts several AI models on one project and gives each the work it does best |
| **Open a website or online shop** | Starts from proven templates, so you don't begin with a blank page |
| **Handle everyday work** | Brings hundreds of ready-made tools for documents, finance, reports, scanned pages, web browsing and more |
| **Have an AI that knows your business** | Teaches a small model from your own manual, then tests it on questions it has never seen |
| **Keep using your favorite apps** | Connects to Claude Desktop, Cursor, VS Code, Telegram, Discord and Slack |

## What it has already built

- **Two complete web applications,** one delivered in 153 pieces of work and the other in 80. Every piece had to pass its
  own test.
- **A whole business system for a cookie company:** an owner's dashboard, apps for the team, an online shop, payments and
  delivery routes. [See the example](examples/oat-and-ember-bakes), shown with fictional names and details.
- **It gets better by reusing its own work.** On the same four tasks, reusing earlier parts cut the AI's workload by 28%
  ([one run of each](bench/models/README.md)).

A person still helped at times, for example when a task could not be done as it was written.

## It runs AI models by itself

Give it a model file and it goes to work. There is no other program to install.

- **Your model, your computer.** BuildBanyan loads the file and runs it. Nothing you type leaves your machine.
- **Small models work better here.** It stops a model from sending broken instructions to its tools, which is where small
  models often fail.
- **It can learn your business.** Teach a model your own documents, on an ordinary processor with no graphics card.
  [See how training works](https://stitap.github.io/buildbanyan/fine-tune-lora.html)

Training is available on request: [ask for an access key](https://github.com/stitaP/buildbanyan/issues). Everything else
is ready to use now.

## Start BuildBanyan

**1. Install** [Node.js](https://nodejs.org/en/download) and [git](https://git-scm.com/downloads). On a Mac with Homebrew,
this also adds [Rust](https://rustup.rs), which is used once to prepare BuildBanyan to run model files:

```bash
brew install node git rust
```

**2. Get BuildBanyan and start it.** It asks which AI model you want to use.

```bash
git clone https://github.com/stitaP/buildbanyan.git
cd buildbanyan
./start.sh setup
./start.sh
```

On Windows, use `.\start.ps1` in place of `./start.sh`.

**3. Open http://127.0.0.1:7420**, choose a folder and type what you want.

[Step-by-step installation for Mac, Windows and Linux](https://stitap.github.io/buildbanyan/install.html)

## Work from GitHub, in the cloud

Open BuildBanyan on your own repository in a browser, or write an issue and get a pull request, with your computer off.
[Set it up once](https://stitap.github.io/buildbanyan/github-builds.html).

## Make pages, dashboards, videos and games

Ask in a chat. Each one is checked in a real browser before you see it. [The Workshop](https://stitap.github.io/buildbanyan/workshop.html)

## Load and run a GGUF file

A GGUF file is an AI model in a single file. Download one, and it runs on your computer.

**1. Download a model.** This one is 2.4 GB and runs on a computer with 8 GB of memory.

```bash
mkdir -p ~/models
curl -L -C - -o ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf \
  https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

**2. Load it and start working:**

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf
```

The first start takes a few minutes longer, once. After that the model loads straight away.

To ask one quick question instead:

```bash
./start.sh engine run ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf "Write a welcome message for my bakery"
```

[Which model should I choose?](https://stitap.github.io/buildbanyan/run-gguf.html) ·
[Use llama.cpp instead](https://stitap.github.io/buildbanyan/guides/#llama-cpp)

## Learn more

**Open to everyone:** [Install](https://stitap.github.io/buildbanyan/install.html) ·
[Run a GGUF file](https://stitap.github.io/buildbanyan/run-gguf.html) ·
[Fine-tuning](https://stitap.github.io/buildbanyan/fine-tune-lora.html) ·
[AI team](https://stitap.github.io/buildbanyan/ai-agent-swarm.html) ·
[FAQ](https://stitap.github.io/buildbanyan/faq.html)

**Free with an account:** [33 full guides](https://stitap.github.io/buildbanyan/guides/), including
[configuration](https://stitap.github.io/buildbanyan/guides/#configuration),
[troubleshooting](https://stitap.github.io/buildbanyan/guides/#troubleshooting) and
[building an app from a description](https://stitap.github.io/buildbanyan/guides/#project-builder).

<a id="status-of-each-part"></a>

<details>
<summary>For developers working on this repository</summary>

| Folder | What it holds |
|---|---|
| `agent/` | The agent, web chat, boards, swarm and fine-tuning loop |
| `src/lib/` | The 367 tools as TypeScript |
| `engines/` | The encrypted trainer and notes on running models |
| `python/` | `pip install stitap-harness` for machines with only Python |
| `bench/` | Measurements and experiments |
| `examples/` | Projects BuildBanyan built |
| `website/` | The documentation website ([how it works](website/README.md)) |

`src/pages/`, `src/convex/`, `desktop/` and `extension/` hold unfinished or design-only work.

```bash
npm install
npm run agent:build
npm test                                 # the full suite takes over 40 minutes
node --test website/test/site.test.mjs
```

Guidelines for agents: [AGENTS.md](AGENTS.md).

</details>

## License

Free for personal use, research, education, charities and public institutions under
[PolyForm Noncommercial 1.0.0](LICENSE). Commercial use needs a separate license: contact the
[stitaP organization](https://github.com/stitaP).
