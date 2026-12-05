/**
 * Local LLM Runner & Qwen Tokenizer Optimizer:
 * - Discovers local GGUF models and Qwen tokenizer assets (tokenizer.json, chat_template.jinja, ggml-vocab-qwen35.gguf)
 * - Computes latest Qwen tokenizer & llama.cpp runtime flags (--jinja, -fa on, -ctk/-ctv, ubatch, mlock, GPU wired limit check)
 * - Starts/stops llama-server cleanly from the UI and wires it into the harness as active model
 * - Exposes live /tokenize inspection via llama-server (with local Qwen BPE fallback when server is stopped)
 */
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, readFileSync, statSync, type WriteStream } from "node:fs";
import { homedir, platform, totalmem } from "node:os";
import { dirname, basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Runtime } from "../runtime/runtime.js";
import { wiredLimitMb } from "../providers/router.js";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

export interface QwenTokenizerProfile {
  family: "qwen3-coder" | "qwen3" | "qwen3.5" | "qwen2.5" | "qwen" | "other";
  label: string;
  source: string;
  jinja: boolean;
  special_tokens: string[];
  tool_parser: string;
  thinking_control: boolean;
  template_file?: string;
  tokenizer_json?: string;
  vocab_gguf?: string;
}

export interface LocalModelEntry {
  name: string;
  alias: string;
  path: string;
  size_mb: number;
  family: QwenTokenizerProfile["family"];
  tokenizer: QwenTokenizerProfile;
  recommended: {
    engine: "tokenwing-moe" | "metal";
    kv: "q4_0" | "q8_0";
    ctx: number | "auto";
    ubatch: number;
    batch: number;
    flash_attn: boolean;
    mlock: boolean;
    fit_margin_mb: number;
    threads: number;
    moe_slots?: number;
    gpu_warning?: string;
  };
}

export function findTokenwingServer(): string | null {
  const home = homedir();
  const cands = [
    join(home, "Documents/AgenticAI/tokenwing/upstream/build-cpu/bin/llama-server"),
    join(home, "Documents/GitHub/tokenwing/build-cpu/bin/llama-server"),
    join(home, "Documents/GitHub/tokenwing/build/bin/llama-server"),
  ];
  for (const c of cands) {
    if (existsSync(c)) return c;
  }
  return null;
}

export function findLlamaServer(): string | null {
  for (const cand of ["/opt/homebrew/bin/llama-server", "/usr/local/bin/llama-server", "llama-server"]) {
    if (cand.startsWith("/")) {
      if (existsSync(cand)) return cand;
    } else {
      const r = spawnSync(platform() === "win32" ? "where" : "which", [cand], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      if (r.status === 0 && r.stdout?.trim()) return r.stdout.trim().split(/\r?\n/)[0];
    }
  }
  return findTokenwingServer();
}

export function findQwenTokenizerAssets(family: QwenTokenizerProfile["family"] = "qwen3-coder"): { template_file?: string; tokenizer_json?: string; tokenizer_config?: string; vocab_gguf?: string; source?: string } {
  const home = homedir();
  const out: { template_file?: string; tokenizer_json?: string; tokenizer_config?: string; vocab_gguf?: string; source?: string } = {};

  const bundledDir = resolve(MODULE_DIR, "../../templates/tokenizers");
  const repoDir = join(home, "Documents/GitHub/tokenwing/models/templates");
  const tplName =
    family === "qwen3-coder" ? "Qwen3-Coder.jinja"
      : family === "qwen3.5" ? "Qwen3.5-4B.jinja"
        : family === "qwen3" ? "Qwen-Qwen3-0.6B.jinja"
          : family === "qwen2.5" ? "Qwen-Qwen2.5-7B-Instruct.jinja"
            : family === "qwen" ? "Qwen-QwQ-32B.jinja"
              : "Qwen3-Coder.jinja";

  for (const [dir, src] of [[bundledDir, "tool-harness/templates/tokenizers (from tokenwing)"], [repoDir, "github/tokenwing"]] as const) {
    const p = join(dir, tplName);
    if (!out.template_file && existsSync(p)) {
      out.template_file = p;
      out.source = src;
      break;
    }
  }

  const vocabOrder = family === "qwen2.5"
    ? [join(home, "Documents/GitHub/tokenwing/models/ggml-vocab-qwen2.gguf"), join(home, "Documents/GitHub/tokenwing/models/ggml-vocab-qwen35.gguf")]
    : [join(home, "Documents/GitHub/tokenwing/models/ggml-vocab-qwen35.gguf"), join(home, "Documents/GitHub/tokenwing/models/ggml-vocab-qwen2.gguf")];
  for (const v of vocabOrder) {
    if (existsSync(v)) { out.vocab_gguf = v; break; }
  }
  return out;
}

export function qwenProfileFor(name: string): QwenTokenizerProfile {
  const low = name.toLowerCase();
  const family: QwenTokenizerProfile["family"] =
    /qwen3[-_]?coder/.test(low) ? "qwen3-coder"
      : /qwen3\.?5/.test(low) ? "qwen3.5"
        : /qwen3/.test(low) ? "qwen3"
          : /qwen2\.?5/.test(low) ? "qwen2.5"
            : /qwen/.test(low) ? "qwen"
              : "other";
  const isQwen = family !== "other";
  const assets = findQwenTokenizerAssets(isQwen ? family : "qwen3-coder");
  const special = isQwen
    ? ["<|im_start|>", "<|im_end|>", "<|endoftext|>", "<tool_call>", "</tool_call>", "<think>", "</think>"]
    : ["<|endoftext|>"];
  return {
    family,
    label: family === "qwen3-coder"
      ? "TokenWing Mac-Mini Qwen3-Coder BPE + XML/Jinja"
      : family === "qwen3" || family === "qwen3.5"
        ? "TokenWing Qwen3 BPE + Thinking Jinja ChatML"
        : isQwen
          ? "TokenWing Qwen2.5 BPE + Jinja ChatML"
          : "GGUF Embedded Jinja Tokenizer",
    source: assets.source ?? "gguf-embedded",
    jinja: true,
    special_tokens: special,
    tool_parser: isQwen ? "qwen3_jinja_xml_native" : "jinja_native",
    thinking_control: family === "qwen3" || family === "qwen3.5" || family === "qwen3-coder",
    ...(isQwen && assets.template_file ? { template_file: assets.template_file } : {}),
    ...(isQwen && assets.vocab_gguf ? { vocab_gguf: assets.vocab_gguf } : {}),
  };
}

function scanGguf(dir: string, depth = 0, out: string[] = [], minBytes = 50 * 1024 * 1024): string[] {
  if (depth > 3 || !existsSync(dir)) return out;
  try {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".git") continue;
        scanGguf(full, depth + 1, out, minBytes);
      } else if (ent.isFile() && /\.gguf$/i.test(ent.name) && !/^ggml-vocab-/i.test(ent.name)) {
        try {
          if (statSync(full).size >= minBytes) out.push(full);
        } catch { /* skip */ }
      }
    }
  } catch { /* skip unreadable */ }
  return out;
}

export function discoverLocalModels(extraDir?: string): { models: LocalModelEntry[]; wired_limit_mb: number; ram_mb: number; llama_server: string | null; tokenwing_server: string | null; qwen_assets: ReturnType<typeof findQwenTokenizerAssets> } {
  const home = homedir();
  const extraResolved = extraDir ? resolve(extraDir.replace(/^~(?=\/|$)/, home)) : "";
  const roots = [
    extraResolved ? { dir: extraResolved, minBytes: 4 } : null,
    { dir: join(home, "Documents/AgenticAI/GGUF"), minBytes: 50 * 1024 * 1024 },
    { dir: join(home, "models"), minBytes: 50 * 1024 * 1024 },
    { dir: join(home, ".cache/lm-studio/models"), minBytes: 50 * 1024 * 1024 },
    { dir: join(home, ".ollama/models"), minBytes: 50 * 1024 * 1024 },
  ].filter((x): x is { dir: string; minBytes: number } => Boolean(x));

  const seen = new Set<string>();
  const files: string[] = [];
  for (const r of roots) {
    for (const f of scanGguf(r.dir, 0, [], r.minBytes)) {
      const abs = resolve(f);
      if (!seen.has(abs)) { seen.add(abs); files.push(abs); }
    }
  }

  const ramMb = Math.round(totalmem() / 1048576);
  const wiredMb = wiredLimitMb();
  const twBin = findTokenwingServer();
  const models: LocalModelEntry[] = files.map((path): LocalModelEntry => {
    const sizeMb = Math.round(statSync(path).size / 1048576);
    const name = basename(path);
    const alias = basename(path, ".gguf").toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    const tok = qwenProfileFor(name);
    const large = sizeMb >= 8000;
    const isMoe = /a\d+b|moe|qwen3[-_]?coder[-_]?30b|qwen3[-_]?30b|gpt-oss/i.test(name);
    const useTokenwing = Boolean(twBin && large && isMoe && ramMb <= 20480);
    const fitsRam = sizeMb <= ramMb * 0.75;
    let gpuWarning: string | undefined;
    if (useTokenwing) {
      gpuWarning = `16 GB Mac mini TokenWing MoE-stream profile active (~23.6 tok/s on Q4_K_M, 72 slots, skip 0.1).`;
    } else if (process.platform === "darwin" && large && wiredMb > 0 && wiredMb < sizeMb + 1800) {
      gpuWarning = `GPU wired limit (${wiredMb} MB) is below model + KV (~${sizeMb + 2000} MB). Run: sudo sysctl iogpu.wired_limit_mb=${Math.max(13312, Math.ceil((sizeMb + 2560) / 1024) * 1024)}`;
    } else if (!fitsRam) {
      gpuWarning = `Model (${Math.round(sizeMb / 1024)} GB) exceeds 75% of system RAM (${Math.round(ramMb / 1024)} GB); mlock disabled to keep macOS responsive.`;
    }
    return {
      name,
      alias,
      path,
      size_mb: sizeMb,
      family: tok.family,
      tokenizer: tok,
      recommended: {
        engine: useTokenwing ? "tokenwing-moe" : "metal",
        kv: useTokenwing ? "q8_0" : (large ? "q4_0" : "q8_0"),
        ctx: (useTokenwing || large) ? 32768 : "auto",
        ubatch: useTokenwing ? 2048 : (large ? 256 : 512),
        batch: useTokenwing ? 2048 : 1024,
        flash_attn: true,
        mlock: useTokenwing ? false : fitsRam,
        fit_margin_mb: large ? 768 : 1024,
        threads: useTokenwing ? 8 : 4,
        ...(useTokenwing ? { moe_slots: /coder/i.test(name) ? 72 : 68 } : {}),
        ...(gpuWarning ? { gpu_warning: gpuWarning } : {}),
      },
    };
  }).sort((a, b) => Number(b.family.startsWith("qwen")) - Number(a.family.startsWith("qwen")) || b.size_mb - a.size_mb);

  return { models, wired_limit_mb: wiredMb, ram_mb: ramMb, llama_server: findLlamaServer(), tokenwing_server: twBin, qwen_assets: findQwenTokenizerAssets("qwen3-coder") };
}

/** Estimate or measure exact tokens for text using running llama-server /tokenize or Qwen BPE + ChatML special tokens. */
export async function tokenizeWithQwen(opts: { text: string; port?: number; modelName?: string }) {
  const text = String(opts.text ?? "");
  const port = Number(opts.port) || 8081;
  const profile = qwenProfileFor(opts.modelName ?? "qwen3-coder");
  // 1. Live llama-server /tokenize if running on port
  try {
    const r = await fetch(`http://127.0.0.1:${port}/tokenize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(2500),
      body: JSON.stringify({ content: text, add_special: true, with_pieces: true }),
    });
    if (r.ok) {
      const j: any = await r.json();
      const tokens = Array.isArray(j.tokens) ? j.tokens : [];
      return {
        source: "llama-server" as const,
        profile,
        count: tokens.length,
        tokens: tokens.slice(0, 120),
      };
    }
  } catch { /* fallback to local Qwen tokenizer estimate */ }

  // 2. Local Qwen ChatML special-token-aware BPE approximation
  const pieces: string[] = [];
  const specialRe = /(<\|im_start\|>|<\|im_end\|>|<\|endoftext\|>|<tool_call>|<\/tool_call>|<think>|<\/think>)/g;
  for (const part of text.split(specialRe)) {
    if (!part) continue;
    if (specialRe.test(part)) {
      pieces.push(part);
      specialRe.lastIndex = 0;
      continue;
    }
    for (const tok of part.match(/ ?[A-Za-z]+| ?[0-9]{1,3}| ?[^\sA-Za-z0-9]|\s+/g) ?? [part]) {
      if (tok.length <= 5) pieces.push(tok);
      else for (let i = 0; i < tok.length; i += 4) pieces.push(tok.slice(i, i + 4));
    }
  }
  return {
    source: "qwen-bpe-estimate" as const,
    profile,
    count: pieces.length,
    tokens: pieces.slice(0, 120).map((piece, idx) => ({ id: 1000 + idx, piece })),
  };
}

export interface LocalStartOpts {
  model_path: string;
  alias?: string;
  engine?: "tokenwing-moe" | "metal";
  moe_slots?: number;
  port?: number;
  ctx?: number | "auto";
  kv?: "q4_0" | "q8_0" | "f16";
  ubatch?: number;
  batch?: number;
  threads?: number;
  fit_margin_mb?: number;
  flash_attn?: boolean;
  mlock?: boolean;
  jinja?: boolean;
  template_file?: string;
  wire_to_harness?: boolean;
}

export class LocalLlmManager {
  private child: ChildProcess | null = null;
  private logStream: WriteStream | null = null;
  private state: {
    starting: boolean;
    engine: "tokenwing-moe" | "metal";
    port: number;
    model_path: string;
    alias: string;
    kv: string;
    ctx: number | "auto";
    jinja: boolean;
    flash_attn: boolean;
    template_file?: string;
    started_at?: number;
    error?: string;
  } = { starting: false, engine: "metal", port: 8081, model_path: "", alias: "", kv: "q4_0", ctx: 32768, jinja: true, flash_attn: true };

  constructor(private rt: Runtime) {
    process.once("exit", () => this.kill());
  }

  private tailLog(lines = 30): string[] {
    const p = join(this.rt.home, "model.log");
    if (!existsSync(p)) return [];
    try { return readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines); } catch { return []; }
  }

  async status() {
    const port = this.state.port || 8081;
    let healthy = false;
    let props: any = null;
    try {
      const hr = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1200) });
      healthy = hr.ok;
      if (healthy) {
        const pr = await fetch(`http://127.0.0.1:${port}/props`, { signal: AbortSignal.timeout(1200) });
        if (pr.ok) props = await pr.json();
      }
    } catch { /* offline */ }

    const managed = !!(this.child && this.child.exitCode === null);
    const activeCtx = Number(props?.default_generation_settings?.n_ctx ?? 0) || (typeof this.state.ctx === "number" ? this.state.ctx : 0);
    const alias = String(props?.model_alias ?? (this.state.alias || (props?.model_path ? basename(String(props.model_path), ".gguf") : "")));
    return {
      running: healthy || managed,
      ready: healthy,
      managed,
      starting: this.state.starting,
      engine: this.state.engine,
      pid: managed ? this.child?.pid ?? null : null,
      port,
      model_path: this.state.model_path || props?.model_path || "",
      alias,
      ctx: activeCtx,
      kv: this.state.kv,
      jinja: this.state.jinja,
      flash_attn: this.state.flash_attn,
      template_file: this.state.template_file ?? null,
      started_at: this.state.started_at ?? null,
      error: this.state.error ?? null,
      llama_server: findLlamaServer(),
      tokenwing_server: findTokenwingServer(),
      wired_limit_mb: wiredLimitMb(),
      ram_mb: Math.round(totalmem() / 1048576),
      harness_model: {
        name: this.rt.cfg.data.model.name,
        base_url: this.rt.cfg.data.model.base_url,
        context_window: this.rt.cfg.data.model.context_window,
      },
      log_tail: this.tailLog(25),
    };
  }

  async start(o: LocalStartOpts) {
    const twBin = findTokenwingServer();
    const useTokenwing = o.engine === "tokenwing-moe" && Boolean(twBin);
    const bin = useTokenwing ? twBin : findLlamaServer();
    if (!bin) throw new Error("llama-server was not found on PATH, /opt/homebrew/bin/llama-server, or tokenwing build-cpu");
    const home = homedir();
    const modelPath = resolve(String(o.model_path ?? "").trim().replace(/^~(?=\/|$)/, home));
    if (!modelPath || !existsSync(modelPath)) throw new Error(`model file not found: ${o.model_path}`);

    await this.stop();

    const port = Math.max(1024, Math.min(65535, Number(o.port) || 8081));
    const alias = String(o.alias || basename(modelPath, ".gguf")).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    const kv = o.kv ?? (useTokenwing ? "q8_0" : "q4_0");
    const ctx = o.ctx === "auto" ? (useTokenwing ? 32768 : "auto") : Math.max(2048, Number(o.ctx) || 32768);
    const ubatch = Math.max(64, Number(o.ubatch) || (useTokenwing ? 2048 : 256));
    const batch = Math.max(256, Number(o.batch) || (useTokenwing ? 2048 : 1024));
    const threads = Math.max(1, Number(o.threads) || (useTokenwing ? 8 : 4));
    const fitMargin = Math.max(256, Number(o.fit_margin_mb) || 768);
    const flashAttn = o.flash_attn !== false;
    const jinja = o.jinja !== false;
    const sizeMb = Math.round(statSync(modelPath).size / 1048576);
    const useMlock = useTokenwing ? false : (o.mlock ?? (sizeMb <= Math.round(totalmem() / 1048576) * 0.75));
    const slots = Math.max(16, Math.min(128, Number(o.moe_slots) || (/coder/i.test(modelPath) ? 72 : 68)));
    const cacheDisk = join(this.rt.home, "cache-disk-" + alias);

    const args = useTokenwing
      ? [
          "-m", modelPath,
          "-fit", "off",
          "-c", String(ctx),
          ...(flashAttn ? ["-fa", "on"] : []),
          "-np", "1", "--cache-ram", "0", "-ngl", "0",
          "-t", String(threads),
          "-ub", String(ubatch), "-b", String(batch),
          "--cache-disk", cacheDisk, "--cache-disk-gb", "8",
          "--moe-stream-cpu-fa", "1", "--moe-stream-cpu-fuse", "1",
          "--moe-stream-cpu-small-ops", "1", "--moe-stream-cpu-mmid-merge", "1",
          "--moe-stream", "model", "--moe-stream-slots", String(slots),
          "--moe-stream-ram-free", "512M", "--moe-stream-io-threads", "2",
          "--moe-stream-gpu-layers", "0", "--moe-stream-policy", "decay",
          "--moe-stream-plan", "1", "--moe-stream-drop-stale", "1",
          "--moe-stream-lookahead", "2", "--moe-stream-overlap", "1", "--moe-stream-promote", "1",
          ...(jinja ? ["--jinja"] : []),
          ...(o.template_file && existsSync(o.template_file) ? ["--chat-template-file", o.template_file] : []),
          "--metrics", "--host", "127.0.0.1", "--port", String(port), "--alias", alias,
        ]
      : [
          "-m", modelPath,
          "-ngl", "99",
          ...(ctx === "auto" ? [] : ["-c", String(ctx)]),
          "--fit", "on", "--fit-target", String(fitMargin),
          "-np", "1",
          ...(flashAttn ? ["-fa", "on"] : []),
          "-ctk", kv, "-ctv", kv,
          "-b", String(batch), "-ub", String(ubatch),
          "-t", String(threads),
          ...(useMlock && process.platform !== "win32" ? ["--mlock"] : []),
          ...(jinja ? ["--jinja"] : []),
          ...(o.template_file && existsSync(o.template_file) ? ["--chat-template-file", o.template_file] : []),
          "--metrics",
          "--host", "127.0.0.1",
          "--port", String(port),
          "--alias", alias,
        ];

    const env = useTokenwing
      ? { ...process.env, MOE_STREAM_SKIP_BELOW: "0.1", MOE_STREAM_SKIP_CANCEL: "1" }
      : process.env;

    this.logStream?.end();
    this.logStream = createWriteStream(join(this.rt.home, "model.log"), { flags: "a" });
    this.logStream.write(`\n=== ${new Date().toISOString()} local-llm (${useTokenwing ? "tokenwing-moe" : "metal"}): starting ${alias} on :${port} (${args.join(" ")})\n`);
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], env });
    child.stdout?.pipe(this.logStream, { end: false });
    child.stderr?.pipe(this.logStream, { end: false });

    this.child = child;
    this.state = {
      starting: true,
      engine: useTokenwing ? "tokenwing-moe" : "metal",
      port,
      model_path: modelPath,
      alias,
      kv,
      ctx,
      jinja,
      flash_attn: flashAttn,
      template_file: o.template_file,
      started_at: Date.now(),
    };

    child.on("exit", (code) => {
      if (this.child === child) {
        this.child = null;
        if (this.state.starting) this.state.error = `llama-server exited (${code}); check model.log`;
        this.state.starting = false;
      }
    });

    // Background readiness watcher (doesn't block HTTP response while 30B loads)
    void (async () => {
      const deadline = Date.now() + 300_000;
      while (Date.now() < deadline && this.child === child && child.exitCode === null) {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
          if (r.ok) {
            let realCtx = typeof ctx === "number" ? ctx : 32768;
            try {
              const pr = await fetch(`http://127.0.0.1:${port}/props`, { signal: AbortSignal.timeout(1500) });
              const pj: any = await pr.json();
              const nc = Number(pj?.default_generation_settings?.n_ctx ?? 0);
              if (nc > 0) realCtx = nc;
            } catch { /* keep ctx */ }
            this.state.starting = false;
            this.state.ctx = realCtx;
            if (o.wire_to_harness !== false) {
              this.rt.cfg.set("model.provider", "openai");
              this.rt.cfg.set("model.base_url", `http://127.0.0.1:${port}/v1`);
              this.rt.cfg.set("model.name", alias);
              this.rt.cfg.set("model.context_window", realCtx);
              this.rt.resetProviders();
            }
            return;
          }
        } catch { /* loading */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (this.child === child && this.state.starting) {
        this.state.starting = false;
        this.state.error = "llama-server did not become healthy within 5 minutes";
      }
    })();

    return this.status();
  }

  async stop() {
    const ch = this.child;
    this.child = null;
    this.state.starting = false;
    if (!ch || ch.exitCode !== null) return { stopped: false };
    const done = new Promise<void>((r) => ch.once("exit", () => r()));
    ch.kill("SIGTERM");
    await Promise.race([done, new Promise((r) => setTimeout(r, 6000))]);
    if (ch.exitCode === null) {
      ch.kill("SIGKILL");
      await Promise.race([done, new Promise((r) => setTimeout(r, 2000))]);
    }
    return { stopped: true };
  }

  kill() {
    try { this.child?.kill("SIGKILL"); } catch { /* ignore */ }
    this.child = null;
  }
}
