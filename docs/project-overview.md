# stitaP — platform overview

<p align="center">
  <strong>An agent runtime · a project builder · a site builder · 367 deterministic tools · tuned for small local models</strong>
</p>

<p align="center">
  <a href="getting-started.md">Getting started</a> ·
  <a href="#what-stitap-provides">What it provides</a> ·
  <a href="#tool-implementation-guide">Implement tools</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="README.md">All docs</a>
</p>

This page explains why stitaP exists, what each part does and how the tool library is built. To install and run it,
start with **[getting-started.md](getting-started.md)**; every guide is listed in **[docs/README.md](README.md)**.

---

## Why stitaP Exists

Most AI agent frameworks assume you have access to GPT-4, Claude, or Gemini — large, expensive, cloud-only models. That locks out:

- **Small businesses** who can't afford $0.03/token API bills
- **On-premise teams** who can't send customer data to the cloud
- **Developers in emerging markets** who need offline-capable agents
- **Legacy hardware owners** who want to revive old servers as AI infrastructure

stitap solves this by building **367 deterministic tools** that do the actual work, so a Small Language Model (SLM) with 3–8B parameters only needs to act as a **decision maker** — picking which tool to call, not how to do the computation.

### The Core Insight

> **An SLM doesn't need to memorize the entire Python pandas API. It just needs to know which tool to call.**

When a user says "What's the EMI on a ₹10 lakh home loan?", the SLM doesn't calculate it. It calls `fin.calc.loan` and returns the answer. The tool does all the math. This is how 3B-parameter models achieve GPT-4-level task completion at 1/100th the cost.

---

## What stitaP Provides

### The agent runtime (`agent/`)

| Capability | Description |
|---|---|
| **Agent that does the work** | Web chat, terminal chat and one-shot tasks. Runs commands, reads and edits files, searches the web, drives a browser, reads documents. `/goal` keeps it working until the result is verified. Guide: [agent-runtime.md](agent-runtime.md) |
| **Project builder** | `kanban design` turns a design document into a researched draft board; workers build each card, and the harness checks every card (own test, committed work, earlier cards still passing, no hollow checks). Guide: [project-builder.md](project-builder.md) |
| **Pipelines** | `/pipeline` builds many spec documents unattended, with regression and visual gates |
| **Site builder** | Websites, stores, CMS and lending portals from maintained MIT/Apache templates; content sites written page by page by a local model with checked facts. Guide: [site-templates.md](site-templates.md) |
| **Automation and integrations** | Schedules, a Telegram/Discord/Slack/webhook gateway, MCP server and clients, an OpenAI-compatible API |
| **Safety** | Approvals for dangerous commands, automatic checkpoints and `/rollback`, protected files, a Docker sandbox for unattended work |
| **Install anywhere** | Node.js from this repository, `pip install stitap-harness`, or a single executable with Node built in. Guide: [install-local.md](install-local.md) |

### The tool library (`src/lib/`)

| Capability | Description |
|---|---|
| **367 deterministic tools** | Finance, analytics, browser automation, documents and OCR, CFD, code generation and more (list below) |
| **Chain engine** | Sequential and parallel tool chains with retry, fallback and conditional routing, with or without a model |
| **Auto-dispatch** | A small model picks the right tool from the registry; two-stage routing widens coverage |
| **Guardrails (CAR framework)** | Control (permissions), agency (autonomy) and runtime (budgets) layers |
| **On-device NLP and OCR** | GGUF models in the browser (wllama), Transformers.js, Tesseract OCR for 13 Indic scripts |

How to use the library from your own code: [tool-library.md](tool-library.md). How the agent reaches the same tools:
[tool-store.md](tool-store.md).

### Capture and video (partly in this repository)

The **Vectra capture** products are webpage → SVG capture, screen recording, a video editor and a tutorial studio.
Their TypeScript code is here (`src/lib/capture/`, `src/lib/video/`, `src/lib/slm/`) and their screens are part of the
web app, which does not build from this repository yet (see the [README](../README.md#status-of-each-part)). The
**desktop app, the browser extension and the Rust capture engine** are described in
[native-apps.md](native-apps.md), [current-tab-extension.md](current-tab-extension.md) and
[self-hosted-capture-service.md](self-hosted-capture-service.md), but their source code is not included here.

### 367 Tools Across 53 Domains

<details>
<summary><strong>Click to expand the domain list</strong> (every tool with its parameters: <a href="tool-catalog.md">tool-catalog.md</a>)</summary>

| Domain | Tools | Examples |
|---|---|---|
| **Browser Automation & Testing** | 42 | Navigate, Click, Type Text, Scroll, Screenshot |
| **Finance & Lending Calculators** | 32 | Create Credit Order, Record Payment, Customer Balance, Mark Overdue EMIs, Parse WhatsApp Message |
| **E-commerce** | 24 | Classify Customer Ticket, Auto-Reply to Ticket, Process Refund, Bulk Process Ticket Queue, Update Order Status |
| **Indic Typography Engine** | 23 | Detect Indic Script, Get Indic Typography Rules, Generate Indic CSS, Generate Indic Design Tokens, Validate Indic Typography |
| **Analytics & Database** | 20 | Import CSV, Import JSON, SQL Query, XQL Query, MDX Query |
| **Engineering Mathematics** | 16 | Polynomial Regression, Symbolic Differentiation, Numerical Integration, ODE Solver, PDE Solver |
| **Design System & Canvas** | 12 | Create Design Canvas, Add Artboard, Add Design Element, Add Component Preset, Auto-Layout |
| **OS & Desktop Integration** | 10 | System Information, Read File, Write File, List Directory, Watch File |
| **Real Estate** | 10 | Create Real Estate Project, Cost Estimation, Sales Pipeline, CRM Follow-up List, Cash Flow Report |
| **Chit Funds** | 9 | Create Chit Group, Record Chit Bid, Close Chit Round, Record Chit Collection, Member Statement |
| **Code Generation** | 9 | Generate Code, Validate Syntax, Language Reference Lookup, Language Profile, Generate Starter File |
| **Sandbox Execution** | 8 | Create Sandbox, Execute in Sandbox, List Sandboxes, Destroy Sandbox, Browse Sandbox Scenarios |
| **Machine Learning** | 8 | Train Model, Predict, Evaluate Model, K-Means Clustering, PCA (Dimensionality Reduction) |
| **Video Editing & Rendering** | 7 | Record Screen, Annotate Frame, Capture Frame, Add Overlay, Add Caption |
| **Diagram & Architecture** | 7 | User Journey Diagram, UI Component Tree, Data Flow Diagram, System Architecture, State Machine Diagram |
| **Document Parsing** | 6 | Extract Steps, Detect Tutorial, Parse FAQ, Generate Tutorial Script, Extract API Reference |
| **Media Processing** | 6 | Render Video, Synthesize Speech, Compose Audio Track, Generate Sticker, Generate Thumbnail |
| **LLM Integration & Prompting** | 6 | Build Prompt, Parse Response, Route to Model, Manage Context, Call LLM |
| **Hugging Face Hub** | 6 | Search HuggingFace Models, Download HuggingFace Model, List Downloaded Models, Delete Downloaded Model, Get Quantization Info |
| **Computational Fluid Dynamics** | 6 | Create CFD Mesh, Solve Navier-Stokes, CFD Post-Processing, CFD Benchmark, CFD Auto-Dispatch |
| **CAR Governance Framework** | 6 | CAR Configuration, Register Agent, Check Spend Rails, Evaluate Gates, Generate AGENTS.md |
| **Agent Orchestration** | 5 | Agent Memory, Agent Skills, Self-Improvement, Real Terminal, Kanban Board |
| **Maps & Geolocation** | 5 | Geocode Address, Reverse Geocode, Calculate Route, Isochrone, Geofence |
| **Mobile Hardware** | 5 | Capture Photo, Get GPS Location, Clipboard, Text-to-Speech, Accelerometer |
| **Inference & Model Management** | 5 | Inference Router, Hardware Probe, Quantization Menu, Model Download, Legacy Server Support |
| **Text Analysis & NLP** | 5 | Train Text Classifier, Classify Text, Extract Keywords, Sentiment Analysis, BM25 Document Ranking |
| **Fractal Analysis** | 5 | Fractal Generator, Fractal Dimension Analyzer, L-System Generator, IFS Fractal Generator, Chaos & Dynamical Systems |
| **Office Document Generation** | 5 | Document Generator, Spreadsheet Generator, Presentation Generator, PDF Generator, Email Generator |
| **OpenViking Context Store** | 5 | Create Viking Project, Index Resource, Query Context, Build LLM Context, WebBuilder Audit |
| **Environment Management** | 4 | Create Environment, Run Code, List Environments, Destroy Environment |
| **Database Connectors** | 4 | Database Query, Database Connect, Schema Inspector, Database Migration |
| **Payment Processing** | 4 | Create Checkout, Verify Payment, Generate Invoice, Manage Subscription |
| **Cloud Storage** | 4 | Upload File, Download File, List Files, Generate Share Link |
| **Real-time Collaboration** | 4 | Create Session, Join Session, Operational Transform, Create Channel |
| **Legacy Server Revival** | 4 | Hardware Detection, Legacy Server Database, llama.cpp Build Optimizer, RAG Server Deployment Kit |
| **Standards** | 4 | Standards Compliance Audit, Quick Security Scan, Accessibility Audit (WCAG 2.2), Code Quality Audit (ISO 25010) |
| **OCR & Text Recognition** | 4 | Indic Script Detector, Indic Text Recognition, Indic Batch OCR, Indic Text Normalizer |
| **Fault Detection & Quality** | 3 | Anomaly / Fault Detection, Statistical Process Control (SPC), Rule-Based Fault Classifier |
| **Graphs & Visualization** | 3 | Chart Generator, Quick Statistics, Fractal Visualization |
| **Email Communication** | 2 | Send Email, Email Template |
| **Chains** | 2 | Chains Run, ReAct Agent |
| **SMS Communication** | 1 | Send SMS |
| **Voice & Text-to-Speech** | 1 | Voice Call / TTS |
| **Catalog** | 1 | Harness Catalog |
| **Graph Execution** | 1 | Graph Run |
| **Session Management** | 1 | Session Modules |
| **Swarm Intelligence** | 1 | Swarm Configure |
| **Enterprise Workflow** | 1 | Enterprise Project |
| **Task Scheduling** | 1 | Task Scheduler |
| **Knowledge Base** | 1 | Knowledge Base (RAG) |
| **Notifications** | 1 | Notifications |
| **Observability & Tracing** | 1 | Run Tracing |
| **Governance** | 1 | Approval Gate |

</details>

### SLM-First Architecture

stitap works with any language model — but it's specifically designed for **Small Language Models** (3–8B parameters) that run locally:

| Hardware | Model | Tokens/sec | What It Can Do |
|----------|-------|------------|----------------|
| Personal laptop (8GB RAM) | GGUF Q4_K_M 3B | ~15 t/s | Single-tool tasks, calculations, simple queries |
| Desktop (16GB RAM) | GGUF Q4_K_M 7B | ~25 t/s | Multi-step chains, e-commerce operations |
| Old server (32GB RAM) | GGUF Q4_K_M 13B | ~12 t/s | Full swarm orchestration, complex workflows |
| Modern NPU (INT4) | Quantized 3B | ~40 t/s | Real-time mobile agent responses |

The SLM's only job: **pick the right tool from the registry.** The tools do all the computation, validation, formatting, and data management.

---

## Getting started

```bash
git clone https://github.com/stitaP/tool-harness.git && cd tool-harness
./start.sh check      # check this machine
./start.sh            # start the agent and its web chat at http://127.0.0.1:7420
```

Choosing a model, first tasks and troubleshooting: [getting-started.md](getting-started.md).

---

## Tool Implementation Guide

### How Tools Work

Every tool in stitaP follows a three-layer architecture:

```
┌─────────────────────────────────────────────┐
│  Layer 1: Tool Manifest (SLM Interface)     │
│  src/lib/store/tools/*.ts                   │
│  → Defines parameters, capabilities, tags   │
│  → SLM reads this to decide which tool      │
├─────────────────────────────────────────────┤
│  Layer 2: Business Logic (Domain Engine)    │
│  src/lib/integrations/*.ts                  │
│  → Pure TypeScript functions                │
│  → Does all computation, validation, I/O    │
│  → Zero external dependencies               │
├─────────────────────────────────────────────┤
│  Layer 3: Tool Registry (Auto-Discovery)    │
│  src/lib/store/registry.ts                  │
│  → Registers all tools in ALL_TOOLS array   │
│  → Categorizes for browsing and search      │
└─────────────────────────────────────────────┘
```

### Creating a New Tool

#### Step 1: Write the Business Logic

Create a file in `src/lib/integrations/`:

```typescript
// src/lib/integrations/weather.ts

export interface WeatherForecast {
  date: string;
  high: number;
  low: number;
  condition: string;
  precipitation: number;
}

export function getForecast(city: string, days: number): WeatherForecast[] {
  // Your deterministic logic here
  // This runs entirely locally — no API calls needed
  return Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.now() + i * 86400000).toISOString().split("T")[0],
    high: 30 + Math.random() * 10,
    low: 20 + Math.random() * 5,
    condition: ["Sunny", "Cloudy", "Rain"][Math.floor(Math.random() * 3)],
    precipitation: Math.random() * 100,
  }));
}
```

#### Step 2: Create the Tool Manifest

Create a file in `src/lib/store/tools/`:

```typescript
// src/lib/store/tools/weather-tools.ts

import type { ToolManifest } from "../tool-types";
import { getForecast } from "@/lib/integrations/weather";

export const WEATHER_TOOLS: ToolManifest[] = [
  {
    id: "weather.forecast",
    name: "Weather Forecast",
    description: "Get weather forecast for a city for the next N days",
    category: "weather",
    author: "stitap",
    version: "1.0.0",
    license: "MIT",
    icon: "Cloud",
    color: "#f97316",
    installs: 0,
    rating: 0,
    ratingCount: 0,
    updatedAt: new Date().toISOString(),
    tags: ["weather", "forecast", "planning"],
    slmFriendly: true,
    parameters: {
      type: "object",
      required: ["city", "days"],
      properties: {
        city: {
          type: "string",
          description: "City name (e.g., 'Hyderabad', 'Mumbai')",
        },
        days: {
          type: "number",
          description: "Number of days to forecast (1-14)",
          minimum: 1,
          maximum: 14,
        },
      },
    },
    execute: async (params: { city: string; days: number }) => {
      const forecast = getForecast(params.city, params.days);
      return {
        city: params.city,
        forecast,
        summary: `Next ${params.days} days in ${params.city}: ` +
          forecast.map(f => `${f.date}: ${f.condition} ${f.high}°C`).join(", "),
      };
    },
    capabilities: [
      {
        name: "forecast",
        description: "Generate weather forecasts for any city",
      },
    ],
  },
];
```

#### Step 3: Register in the Store

Edit `src/lib/store/registry.ts`:

```typescript
// Add import at the top
import { WEATHER_TOOLS } from "./tools/weather-tools";

// Add to ALL_TOOLS array
export const ALL_TOOLS: ToolManifest[] = [
  // ... existing tools ...
  ...WEATHER_TOOLS,
];

// Add category entry to CATEGORIES
export const CATEGORIES: ToolCategoryDef[] = [
  // ... existing categories ...
  {
    id: "weather",
    name: "Weather",
    icon: "Cloud",
    description: "Weather forecasting and atmospheric analysis",
    toolCount: WEATHER_TOOLS.length,
  },
];
```

#### Step 4: Add the Category Type

Edit `src/lib/store/tool-types.ts`:

```typescript
// Add to ToolCategory union
export type ToolCategory =
  | "browser"
  | "analytics"
  // ... existing categories ...
  | "weather";  // ← Add this
```

#### Step 5: Verify

```bash
# Typecheck
bun tsc -b --noEmit

# The tool now appears in /store and is available to the SLM
```

### Tool Design Principles

1. **Deterministic output** — Same input always produces same output. No randomness, no hallucination.
2. **SLM-friendly** — Parameters use simple types (string, number, boolean). No complex nested objects.
3. **Self-contained** — Each tool does its own validation, computation, and formatting.
4. **No external dependencies** — Tools run entirely in the browser or sandbox. No API keys needed.
5. **Error messages for humans** — When a tool fails, it returns a clear error message the SLM can relay.

### Adding Tools to Multiple Categories

```typescript
export const MY_TOOLS: ToolManifest[] = [
  {
    id: "mytool.analysis",
    tags: ["analysis", "reporting", "finance"],
    // Multiple tags = appears in multiple category searches
  },
];
```

### Tool Execution Flow

```
User: "What's the best loan prepayment strategy?"

1. SLM reads tool registry
2. SLM picks: fin.calc.loan (param: { amount, rate, tenure, prepay })
3. SLM calls: fin.calc.loan({ amount: 1000000, rate: 8.5, tenure: 20, prepay: 50000 })
4. Tool computes: EMI schedule with prepayment scenarios
5. SLM formats response: "Prepaying ₹50K/year saves ₹2.3L interest..."
6. User sees: Human-readable answer with exact numbers
```

---

## Architecture

```
tool-harness/
├── start.sh, start.ps1          one-command start (logic in agent/scripts/start.mjs)
├── agent/                       the agent runtime (Node.js 20.3+, zero runtime dependencies)
│   ├── src/                     TypeScript: cli, loop, tools, kanban, site, server, gateway, mcp, cron, memory, safety
│   ├── dist/                    compiled JavaScript (committed, runs without a build)
│   ├── skills/ templates/ ui/   bundled skills, site template packs, web chat
│   └── store/                   the Tool Store bundle of the 367 library tools
├── src/
│   ├── lib/
│   │   ├── store/               tool registry (registry.ts: ALL_TOOLS, CATEGORIES) and tools/ manifests
│   │   ├── integrations/        business engines: finance, microfinance, chit fund, real estate, e-commerce, codegen…
│   │   ├── chains/              chain engine and the ReAct agent executor
│   │   ├── harness/             CAR guardrails: control, agency, runtime, spend rails, evaluation gates
│   │   ├── inference/           device probing, backend routing, quantization choices
│   │   ├── sandbox/ cfd/ math/ ml/ nlp/ capture/ …   other engines
│   ├── pages/ components/       React web app (see the README for its build status)
│   └── convex/                  Convex backend for the web app
├── python/                      pip package: launcher, SDK, pure-Python lite engine
├── bench/moe-stream/            experimental SSD-streamed MoE engine (Apple Silicon)
├── examples/                    projects built end to end by the harness
└── docs/                        guides and reference
```

---

## Deployment

| Where | How |
|---|---|
| A laptop or desktop with a local model | `./start.sh --model <file.gguf>`: [getting-started.md](getting-started.md) |
| A Linux server, as a service | systemd unit and SSH access: [install-local.md §5](install-local.md#5-linux-server-headless) |
| A machine with only Python | `pip install stitap-harness`: [python/README.md](../python/README.md) |
| A machine where nothing may be installed | the single executable (`npm --prefix agent run build:sea`): [agent-runtime.md §7](agent-runtime.md#7-packaging) |
| Old or low-power hardware | small models and the `slm` tool profile: [install-local.md §1](install-local.md#1-choose-hardware-and-model) |

The design for a hosted, multi-user deployment is in [deployment-architecture.md](deployment-architecture.md).

---

## Tech Stack

- **Agent runtime:** Node.js 20.3+ with zero runtime dependencies; SQLite (`node:sqlite`) state with full-text search;
  llama.cpp, any OpenAI-compatible server, or Anthropic models; Safari, Chrome or Playwright for browser control
- **Tool library:** TypeScript, runs in a browser, Node.js or Bun
- **Inference:** llama.cpp, Ollama, LM Studio, vLLM, wllama (llama.cpp in WebAssembly), Transformers.js / ONNX Runtime
- **Web app:** Vite, React 19, Tailwind CSS v4, shadcn/ui, Convex
- **Python package:** Python 3.8+ standard library only (lite engine)

---

## Contributing

stitaP is source-available under the PolyForm Noncommercial License 1.0.0 (noncommercial use only). To add a tool to the
library:

1. Write the logic in `src/lib/integrations/`
2. Create the tool manifest in `src/lib/store/tools/`
3. Register it in `src/lib/store/registry.ts` (and its category in `src/lib/store/tool-types.ts`)
4. Rebuild the agent's Tool Store bundle: `npm run agent:store`, then `npm run agent:catalog` for tool-catalog.md
5. Run `npm test` and open a pull request

The [Tool Implementation Guide](#tool-implementation-guide) above has detailed examples.

---

## License

PolyForm Noncommercial 1.0.0 — noncommercial use only. See [LICENSE](../LICENSE) for details.
