/**
 * Configuration: ~/.stitap/config.yaml (behaviour) + ~/.stitap/.env (secrets only)
 * + an optional admin policy file that enforces settings across the machine.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { parseYaml, stringifyYaml } from "./util/yaml.js";
import { deepMerge, getPath, setPath } from "./util/misc.js";
import { ROUTER_DEFAULTS, type RouterConfig } from "./providers/router.js";

/** A named agent (config.yaml `agents:`): a chat or subagent runs with these instructions, tools and model. */
export interface AgentDef {
  description?: string;
  instructions?: string;               // appended to the system prompt
  tool_profile?: "slm" | "standard" | "full";
  tools?: string[];                    // exact tool allow-list (overrides tool_profile)
  model?: { name?: string; base_url?: string; provider?: string; temperature?: number; api_key_env?: string; max_output_tokens?: number; context_window?: number | "auto"; context_budget?: number; request_timeout?: number; extra_body?: Record<string, unknown> };
  personality?: string;
  max_iterations?: number;             // steps per turn
  /** swarm member (kanban swarm): what the Manager may give it and how many cards it works at once */
  swarm?: { strengths?: string[]; max_parallel?: number; manager?: boolean; enabled?: boolean };
}

export interface ModelConfig {
  provider: string; // "openai" (any OpenAI-compatible) | "anthropic" | "scripted"
  base_url: string;
  name: string;
  api_key_env?: string;
  api_key?: string;
  tool_mode?: "auto" | "native" | "react";
  context_window?: number;
  max_output_tokens?: number; // cap per reply; 0 = auto (whatever the context window has left after the prompt)
  temperature?: number;
  headers?: Record<string, string>;
  extra_body?: Record<string, any>;
  /** seconds to wait for one model response (default 600); raise it for large local models on CPU */
  request_timeout?: number;
}

export const DEFAULT_CONFIG = {
  model: {
    provider: "openai",
    base_url: "http://localhost:11434/v1",
    name: "qwen2.5:7b-instruct",
    api_key_env: "OPENAI_API_KEY",
    tool_mode: "auto",
    context_window: 32768,
    max_output_tokens: 4096,
    temperature: 0.3,
  } as ModelConfig,
  fallback_models: [] as ModelConfig[],
  aux: {} as Partial<ModelConfig>,
  agent: {
    max_iterations: 60,
    diagnostics_after_edit: true,   // write_file/patch results include the compiler's errors for the edited file (tsc, node --check, py_compile, JSON)
    format_after_edit: false,       // format edited files with the project's formatter (prettier/biome/ruff/black/gofmt, else eslint --fix)
    write_nudge_after: 0,   // >0: after this many tool steps in a row that write nothing, a harness note tells the model to write now (slow local models over-read)
    tool_profile: "standard", // slm | standard | full
    tool_selection: "auto" as "auto" | "on" | "off", // planner picks per-task tools from a one-line catalog: auto = only when the full tool set would crowd the window
    max_tool_output_chars: 12000,
    parallel_tools: true,
    memory_nudge_every: 8,
    personality: "",
    default_cwd: "", // folder new chats start in (like opening Claude Code in a project); "" = where the harness started
    stream: true,
    retries: 3,
    effort: "", // reasoning effort for new chats: off | low | medium | high | xhigh | max ("" = the model default); /effort per chat
    output_style: "", // concise | explanatory | learning | report | a file in <home>/output-styles; /output-style per chat
  },
  compression: { enabled: true, threshold: 0.6, keep_last: 8, pinned_summary: "model" as "model" | "log" },
  goals: { max_turns: 20, max_idle_turns: 4 }, // pause a goal after this many consecutive turns that called no tool (0 = never)
  loops: { max_ticks: 100 },
  terminal: { backend: "local", shell: "auto", timeout: 120, docker_image: "python:3.12-slim", ssh_host: "", cwd: "", sandbox_write: [] as string[], sandbox_network: false },
  approvals: { mode: "ask", allow_patterns: [] as string[], timeout: 300 },
  checkpoints: { enabled: true, max_files: 20000 },
  tools: { disabled: [] as string[], deferred: [] as string[], enabled: [] as string[] },
  browser: { mode: "launch", headless: true, executable_path: "", channel: "", cdp_url: "http://127.0.0.1:9222", user_data_dir: "", args: [] as string[] },
  desktop: { enabled: true, approve_reads: false },
  capture: { enabled: true, skip_permission_check: false }, // screen_capture / screen_record / camera_capture
  web: { search_provider: "duckduckgo", extract_with: "fetch" as "fetch" | "browser", searxng_url: "", brave_api_key_env: "BRAVE_API_KEY", tavily_api_key_env: "TAVILY_API_KEY", allow_private: false, egress_allowlist: [] as string[],
    docs_lookup: "ask" as "ask" | "always" | "never", // docs_lookup tool: ask once per chat (headless runs: no), always, never
    docs_domains: [] as string[] }, // extra official documentation sites for docs_lookup (host or host/path)
  memory: { memory_chars: 2200, user_chars: 1375 },
  skills: { external_dirs: [] as string[] },
  curator: { enabled: true, min_tool_calls: 6, auto_save_skills: true },
  delegation: { max_concurrent: 3, max_iterations: 30 },
  cron: { enabled: true, approval_mode: "deny" },
  // allowed_hosts: extra exact host names a loopback server answers, e.g. its own `tailscale serve` name (tailnet only)
  server: { host: "127.0.0.1", port: 7420, cors_origins: ["http://localhost:5173", "http://127.0.0.1:5173"], api_key: "", allowed_hosts: [] as string[] },
  gateway: {
    telegram: { enabled: false, token_env: "TELEGRAM_BOT_TOKEN", allowed_users: [] as string[] },
    discord: { enabled: false, token_env: "DISCORD_BOT_TOKEN", allowed_users: [] as string[] },
    slack: { enabled: false, bot_token_env: "SLACK_BOT_TOKEN", app_token_env: "SLACK_APP_TOKEN", allowed_users: [] as string[] },
    webhooks: {} as Record<string, { secret_env?: string; prompt?: string }>,
  },
  mcp_servers: {} as Record<string, any>,
  agents: {} as Record<string, AgentDef>,
  mcp_serve: { toolsets: ["files", "web", "memory", "skills", "store"] as string[] },
  security: { redact_tool_output: true, blocked_paths: ["~/.ssh", "~/.aws", "~/.gnupg"] as string[], protected_paths: [] as string[] }, // protected: file tools never write there (also .stitap-protected files)
  plugins: { enabled: true },
  store_bridge: { enabled: true, path: "" },
  hooks: {} as Record<string, (string | { match?: string; command: string })[]>, // shell hooks per event; pre_tool_call exit code 2 blocks the call
  ui: { statusline: { enabled: true, command: "" }, vim: false, keybindings: {} as Record<string, string> }, // CLI: status line above the prompt (command = your own script), vi keys, key → slash command
  kanban: { workers: 1, worktrees: false, escalate_to: "" as string, worker_web: true, enabled: true, guard_chat_writes: true, cwd: "", max_attempts: 5, test_timeout_s: 600, attempt_minutes: 180, enforce_commit_keys: true, verify: true, worker_tier: "auto" as "auto" | "fast" | "strong", default_board: "Main", tier_by_kind: { tests: "fast", gate: "fast" } as Record<string, "fast" | "strong">,
    // MF010 = 10th main feature, US0101 = its first story, BG0101 its first bug; every story or bug needs a main feature
    numbering: { feature_prefix: "MF", story_prefix: "US", bug_prefix: "BG", feature_digits: 3, story_digits: 1 },
    /** kanban import makes a DRAFT: its tickets wait in backlog until the user approves them (kanban approve) */
    import_draft: true,
    design: { max_searches: 12, max_cited: 6, pages_per_question: 2, pdfs_per_question: 1, research_rounds: 2, max_pdf_mb: 40, prior_art: true, max_repos: 3, max_repo_mb: 200, check_references: true, stories_per_epic: 8, search_delay_ms: 2500 } }, // tier_by_kind: which router tier a kind of ticket prefers (the small model for testing work); design: design document → draft board (kanban design)
  lsp: { enabled: true, servers: {} as Record<string, { command: string; args?: string[]; exts: string[]; roots?: string[]; languageId?: string }> }, // lsp tool: extra/override language servers
  router: ROUTER_DEFAULTS as RouterConfig, // starts/stops llama-server and picks a fast or strong model per request
};

export type Config = typeof DEFAULT_CONFIG;

export function stitapRoot(): string {
  return process.env.STITAP_ROOT || join(homedir(), ".stitap");
}

/** Resolve the home for a profile. Profiles are fully isolated homes. */
export function resolveHome(profile?: string): string {
  if (process.env.STITAP_HOME && !profile) return process.env.STITAP_HOME;
  const root = stitapRoot();
  if (!profile || profile === "default") return process.env.STITAP_HOME || root;
  if (!/^[A-Za-z0-9_.-]+$/.test(profile)) throw new Error(`invalid profile name: ${profile}`);
  return join(root, "profiles", profile);
}

export function policyPath(): string {
  if (process.env.STITAP_POLICY_FILE) return process.env.STITAP_POLICY_FILE;
  const p = platform();
  if (p === "win32") return join(process.env.ProgramData || "C:\\ProgramData", "stitap", "policy.yaml");
  if (p === "darwin") return "/Library/Application Support/stitap/policy.yaml";
  return "/etc/stitap/policy.yaml";
}

export interface AdminPolicy {
  enforce?: Record<string, any>; // dotted config path → forced value
  disable_tools?: string[];
  message?: string;
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export class ConfigStore {
  readonly home: string;
  data: Config;
  env: Record<string, string> = {};
  policy: AdminPolicy | null = null;
  readonly path: string;
  /** what config.yaml itself contains (before defaults are merged in) */
  private user: any = {};

  constructor(home: string) {
    this.home = home;
    this.path = join(home, "config.yaml");
    ensureHome(home);
    this.data = DEFAULT_CONFIG;
    this.reload();
  }

  reload(): void {
    let user: any = {};
    if (existsSync(this.path)) {
      try { user = parseYaml(readFileSync(this.path, "utf8")) ?? {}; }
      catch (e: any) { throw new Error(`config.yaml is invalid: ${e.message}`); }
    }
    this.user = user;
    let data = deepMerge(DEFAULT_CONFIG, user);
    const envPath = join(this.home, ".env");
    this.env = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
    const pp = policyPath();
    if (existsSync(pp)) {
      try {
        this.policy = parseYaml(readFileSync(pp, "utf8")) as AdminPolicy;
        for (const [k, v] of Object.entries(this.policy?.enforce ?? {})) setPath(data, k, v);
      } catch { this.policy = null; }
    }
    this.data = data;
  }

  /** Secret lookup: process env wins, then ~/.stitap/.env */
  secret(name?: string): string | undefined {
    if (!name) return undefined;
    return process.env[name] ?? this.env[name];
  }

  allSecretValues(): string[] {
    return Object.values(this.env).filter((v) => v && v.length >= 8);
  }

  isLocked(path: string): boolean {
    return !!this.policy?.enforce && Object.prototype.hasOwnProperty.call(this.policy.enforce, path);
  }

  get(path: string): any { return getPath(this.data, path); }

  /** True when config.yaml (or the admin policy) sets this key, i.e. the value is a choice, not a default. */
  userSet(path: string): boolean {
    return getPath(this.user, path) !== undefined || (!!this.policy?.enforce && Object.prototype.hasOwnProperty.call(this.policy.enforce, path));
  }

  set(path: string, value: any): void {
    if (this.isLocked(path)) throw new Error(`"${path}" is enforced by the administrator policy (${policyPath()})`);
    let user: any = {};
    if (existsSync(this.path)) user = parseYaml(readFileSync(this.path, "utf8")) ?? {};
    setPath(user, path, value);
    writeFileSync(this.path, stringifyYaml(user) + "\n");
    this.reload();
  }

  setSecret(name: string, value: string): void {
    const envPath = join(this.home, ".env");
    const cur = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
    const lines = cur.split(/\r?\n/).filter((l) => l && !l.startsWith(`${name}=`));
    lines.push(`${name}=${value}`);
    writeFileSync(envPath, lines.join("\n") + "\n");
    try { chmodSync(envPath, 0o600); } catch { /* windows */ }
    this.reload();
  }
}

export function ensureHome(home: string): void {
  for (const d of ["", "logs", "memories", "skills", "spill", "checkpoints", "cron", "plugins", "tmp", "files"]) {
    const p = join(home, d);
    if (!existsSync(p)) mkdirSync(p, { recursive: true });
  }
  const cfg = join(home, "config.yaml");
  if (!existsSync(cfg)) writeFileSync(cfg, STARTER_CONFIG);
}

const STARTER_CONFIG = `# stitaP agent configuration. Secrets go in .env next to this file, never here.
# Full reference: https://stitap.github.io/tool-harness/guides/#agent-runtime
model:
  provider: openai              # openai = any OpenAI-compatible server (Ollama, llama.cpp, LM Studio, vLLM, OpenRouter, Azure gateway)
  base_url: http://localhost:11434/v1
  name: qwen2.5:7b-instruct
  api_key_env: OPENAI_API_KEY   # name of the variable in .env (optional for local servers)
  tool_mode: auto               # auto | native | react (text protocol for models without tool calling)
  context_window: 32768

agent:
  tool_profile: standard        # slm (~10 tools) | standard | full
  max_iterations: 60

approvals:
  mode: ask                     # ask | yolo | deny

terminal:
  backend: local                # local | seatbelt (macOS sandbox) | docker | ssh
`;
