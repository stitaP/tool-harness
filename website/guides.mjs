/** The guides that need a sign-up. Only titles and summaries are public; the text goes to Firestore (publish-guides.mjs). */
export const guides = [
  ["Use BuildBanyan", [
    ["agent-runtime", "The complete agent guide", "Chat commands, tools, goals, pipelines, memory, skills, schedules, integrations and security."],
    ["project-builder", "Build an app from a design document", "Draft board, review, workers, and how each card is checked."],
    ["swarm", "Run several models as one team", "Agents, strengths, the Manager, limits, live view and recordings."],
    ["site-templates", "Build websites, stores and portals", "Templates, content sites, research with sources, publishing."],
    ["hybrid", "Split work between local and stronger models", "Small cards stay local, hard ones go to a stronger model."],
  ]],
  ["Set up and configure", [
    ["getting-started", "Getting started, step by step", "Prerequisites, choosing a model, first tasks."],
    ["install-local", "Install on macOS, Windows, Linux and servers", "Hardware, model sizes, running as a service, launcher settings."],
    ["configuration", "Configuration reference", "Every section of config.yaml, profiles, secrets, environment variables and admin policy."],
    ["troubleshooting", "Troubleshooting", "Find the failing part, read the right log, fix the common errors."],
  ]],
  ["Local models and fine-tuning", [
    ["run-models", "Running and training models in depth", "Memory, context, adapters, training options, reading the results."],
    ["llama-cpp", "Run a model with llama.cpp instead", "The alternative command, graphics cards, installation on each system."],
    ["finetune", "Datasets and fine-tuning from a manual", "Generate checked questions, train in rounds, update when the manual changes."],
  ]],
  ["Tools and reuse", [
    ["tool-store", "How the agent runs the ready-made tools", "Executors, credentials, approvals and state."],
    ["tool-library", "Use the tools from TypeScript", "Chains, routing, profiles and guardrails."],
    ["tool-catalog", "Tool catalog", "Every tool with its parameters."],
    ["capabilities", "Reuse finished work", "How a card finds and uses modules that already exist."],
    ["goldfish-review", "Fresh-context reviews", "Reviews of boards, epics and cards."],
    ["nlp-layer", "On-device language tools", "In-browser models, OCR and text processing."],
    ["agent-design-engine", "Design engine", "Design tokens, components and export."],
    ["testing", "Test suites", "What is tested and how to run it."],
  ]],
  ["Use cases and background", [
    ["project-overview", "Project overview", "Why it exists and how the parts fit."],
    ["enterprise-use-cases", "Enterprise use cases", "Scenarios and the tool chains that serve them."],
    ["business-verticals-use-cases", "Business verticals", "Finance, real estate, microfinance and more."],
    ["microfinance-use-case", "Microfinance guide", "Implementation guide for a credit business."],
    ["deployment-architecture", "Hosted deployment design", "A design for a multi-user deployment."],
    ["hermes-parity-plan", "Agent runtime plan", "The original plan and its status."],
    ["website-builder-plan", "Site builder plan", "The plan behind the site builder."],
    ["independence-review", "Independence review", "Removing external dependencies."],
    ["roadmap", "Capture product roadmap", "Plans for the capture products."],
    ["native-apps", "Capture: native apps", "Desktop and mobile architecture."],
    ["current-tab-extension", "Capture: browser extension", "Plan and architecture."],
    ["self-hosted-capture-service", "Capture: self-hosted service", "Running the capture service."],
    ["web-store-listing", "Capture: store listing", "Listing text and signed updates."],
  ]],
].map(([group, list]) => ({ group, list: list.map(([id, title, summary]) => ({ id, title, summary })) }));
export const guideIds = new Set(guides.flatMap((g) => g.list.map((x) => x.id)));
