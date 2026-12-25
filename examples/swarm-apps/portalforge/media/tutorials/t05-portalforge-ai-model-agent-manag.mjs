// Tutorial 5: PortalForge AI — Model & Agent Management (Owner)
// Shows how an owner searches Hugging Face for GGUF models, manages local
// models and the llama.cpp server, configures API agents, and sets the
// quantization filter in Settings.

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

// The recorder navigates to the tutorial URL before it calls setup(), so the
// demo server has to be up before the recording starts.
await startDemoServer();

export default {
  id: "t05-portalforge-ai-model-agent-manag",
  url: `${BASE}/ai/models.html`,
  phone: false,
  setup: async (page) => {
    await demoSignIn(page, "owner");
    await page.goto(`${BASE}/ai/models.html`, { waitUntil: "load" });
  },
  steps: [
    {
      say: "In this video you will learn how to manage AI models and agents in PortalForge: searching Hugging Face, running a local model, adding an API agent, and setting the quantization filter.",
      cap: "PortalForge AI: Model & Agent Management",
      do: (h) => h.title(titleCard(5, "Model & Agent Management", "Search models, run a local server, configure API agents", ["Search Hugging Face models", "Local models and llama.cpp server", "API agents", "Quantization filter"], "PortalForge", 6)),
    },
    {
      say: "This is the Hugging Face model search. It lists GGUF text-generation models and shows how much RAM each one needs.",
      cap: "Hugging Face model search",
      do: async (h) => {
        await h.title(null);
        await h.point("#free-ram-display");
      },
    },
    {
      say: "Type a model family into the search box, for example llama, and press Search.",
      cap: "Search for a model",
      do: async (h) => {
        await h.type("#search-query", "llama", { clear: true });
        await h.click('#search-form button[type="submit"]');
        await h.wait(3000);
      },
    },
    {
      say: "Each row shows the file name, repository, size, quantization, the RAM it needs, and whether it fits in your free memory.",
      cap: "RAM-aware results",
      do: (h) => h.point("#models-table"),
    },
    {
      say: "The Min Quantization dropdown controls the lowest quantization level shown. Q4_K_M is the default.",
      cap: "Min quantization filter",
      do: (h) => h.point("#quantization-filter"),
    },
    {
      say: "Now open the Local Models page, where downloaded models and the local llama.cpp server live.",
      cap: "Local models & server",
      do: async (h) => {
        await h.page.goto(`${BASE}/ai/local.html`, { waitUntil: "load" });
        await h.wait(1200);
      },
    },
    {
      say: "Downloaded models are listed here with their size and quantization. If none are downloaded yet, this page links you back to the search.",
      cap: "Downloaded models",
      do: (h) => h.point("#models-section"),
    },
    {
      say: "Pick a downloaded model, set the context size and thread count, then press Start Server to launch llama.cpp.",
      cap: "Start the local server",
      do: async (h) => {
        await h.point("#model-select");
        await h.point("#context-size");
        await h.point("#thread-count");
        await h.point("#start-btn");
      },
    },
    {
      say: "Once running, the status card shows the process id, port, uptime, health and tokens per second. Stop Server shuts it down.",
      cap: "Server status",
      do: async (h) => {
        await h.point("#stop-btn");
      },
    },
    {
      say: "Next, open the API Agents page to configure cloud providers such as NVIDIA, OpenRouter, or any OpenAI-compatible endpoint.",
      cap: "API agents",
      do: async (h) => {
        await h.page.goto(`${BASE}/ai/agents.html`, { waitUntil: "load" });
        await h.wait(1200);
      },
    },
    {
      say: "Click Add Agent to open the dialog.",
      cap: "Add an agent",
      do: (h) => h.click("#add-agent-btn"),
    },
    {
      say: "Give the agent a name, pick a provider type, and enter the model. For NVIDIA the base URL is filled in for you.",
      cap: "Name, type and model",
      do: async (h) => {
        await h.type("#agent-name", "Demo NVIDIA Agent", { clear: true });
        await h.select("#agent-type", "nvidia");
        await h.type('#nvidia-fields input[name="model"]', "nvidia/llama-3.1-nemotron-70b-instruct", { clear: true });
      },
    },
    {
      say: "Paste your API key. It is stored encrypted and never shown again. Set a monthly token budget and a context limit, then press Add Agent.",
      cap: "API key and budget",
      do: async (h) => {
        await h.type("#agent-api-key", "demo-key-not-a-real-secret", { clear: true });
        await h.point("#agent-token-budget");
        await h.point("#agent-context-limit");
        await h.click("#dialog-submit");
        await h.wait(1500);
      },
    },
    {
      say: "The new agent appears as a card. From here you can test the connection or delete the agent.",
      cap: "Your agents",
      do: (h) => h.point("#agents-container"),
    },
    {
      say: "Finally, open Settings and choose AI Model Management to control which quantizations appear in search.",
      cap: "AI settings",
      do: async (h) => {
        await h.page.goto(`${BASE}/settings/ai.html`, { waitUntil: "load" });
        await h.wait(1200);
      },
    },
    {
      say: "The Quantization Filter toggle controls whether Q2_K and Q3_K models appear in search results. Turn it on to include them, or leave it off to show only Q4_K_M and higher.",
      cap: "Quantization filter",
      do: async (h) => {
        await h.point(".toggle-switch");
        await h.click(".toggle-switch");
        await h.wait(800);
        await h.click(".toggle-switch");
        await h.wait(800);
      },
    },
    {
      say: "That is model and agent management in PortalForge: search Hugging Face, run models locally, connect cloud agents, and tune the quantization filter.",
      cap: "You're all set",
      do: (h) => h.title(titleCard(5, "Model & Agent Management", "You can now manage models and agents", ["Search Hugging Face", "Run a local server", "Add API agents", "Set the quantization filter"], "PortalForge", 6)),
    },
  ],
};
