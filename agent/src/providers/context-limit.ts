/**
 * Context window discovery for remote OpenAI-compatible endpoints (`context_window: auto`).
 *
 * Why: the DineFlow agents (NVIDIA mistral-large-4 and nemotron-3-ultra) ran with a hand-set context_window of 32768
 * while the endpoint accepts 1,048,576 tokens. The harness compacted their conversations, cut file reads and dropped
 * history at 3% of what the model can hold, so the models lost sight of the files they had just edited, re-read
 * them in loops and re-added imports that were already there.
 *
 * Endpoints do not list context length in /v1/models (NVIDIA returns only id/owner), but they say it when a request
 * asks for too much. Two tiny requests find it:
 *   1. max_tokens far too large  -> "Max tokens must not exceed 1048576"          (the gateway cap C)
 *   2. max_tokens = C            -> {"details":{"type":"context_length","limit":L}} (the model's window L)
 *                                   or a normal reply (the window holds the prompt plus C: use C)
 * vLLM / OpenAI style messages ("maximum context length is 131072 tokens") are read too. Results are cached per
 * endpoint+model in <profile>/context-limits.json for 7 days, so a swarm start costs nothing after the first probe.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TTL_MS = 7 * 24 * 3600_000;
const mem = new Map<string, { limit: number; at: number }>();
let cacheFile = "";

/** Where discovered limits are kept (set once by the runtime to <profile home>/context-limits.json). */
export function setContextCacheDir(home: string): void { cacheFile = join(home, "context-limits.json"); loadFile(); }

const keyOf = (baseUrl: string | undefined, model: string) => `${(baseUrl ?? "").replace(/\/+$/, "")}|${model}`;

function loadFile(): void {
  if (!cacheFile || !existsSync(cacheFile)) return;
  try { for (const [k, v] of Object.entries(JSON.parse(readFileSync(cacheFile, "utf8")) as Record<string, { limit: number; at: number }>)) if (v?.limit > 0) mem.set(k, v); } catch { /* unreadable: probe again */ }
}

function saveFile(): void {
  if (!cacheFile) return;
  try { writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(mem), null, 1)); } catch { /* best effort */ }
}

/** A limit found earlier for this endpoint and model (0 when none, or older than 7 days). */
export function knownContextLimit(baseUrl: string | undefined, model: string): number {
  const v = mem.get(keyOf(baseUrl, model));
  return v && Date.now() - v.at < TTL_MS ? v.limit : 0;
}

export function rememberContextLimit(baseUrl: string | undefined, model: string, limit: number): void {
  if (!(limit > 0)) return;
  mem.set(keyOf(baseUrl, model), { limit, at: Date.now() });
  saveFile();
}

/** The numbers an over-limit error names: cap = the most max_tokens may be; limit = the model's whole context window. */
export function parseLimitError(body: string): { cap?: number; limit?: number } {
  let j: any; try { j = JSON.parse(body); } catch { j = undefined; }
  const d = j?.details ?? j?.error?.details;
  if (d && /context/i.test(String(d.type ?? "")) && Number(d.limit) > 0) return { limit: Number(d.limit) };
  const text = typeof j === "object" && j ? JSON.stringify(j) : body;
  const ctx = /maximum context length (?:is|of) (\d+)|context (?:length|window) (?:is|of|limit(?: is)?) (\d+)|max_model_len[^\d]{0,10}(\d+)|context_length_exceeded[^\d]{0,80}(\d{4,})/i.exec(text);
  if (ctx) return { limit: Number(ctx[1] ?? ctx[2] ?? ctx[3] ?? ctx[4]) };
  const cap = /max(?:imum)?[ _]tokens? (?:must not exceed|must be (?:less than or equal to|<=)|cannot exceed|should be at most|is limited to) (\d+)/i.exec(text);
  if (cap) return { cap: Number(cap[1]) };
  return {};
}

type Post = (maxTokens: number) => Promise<{ status: number; body: string }>;

/** Find the context window with at most two tiny requests (see the file header). 0 when the endpoint does not say. */
export async function probeContextLimit(post: Post): Promise<number> {
  const first = await post(1 << 30);
  if (first.status < 400) return 0;                          // accepted a billion tokens: it is not telling
  const a = parseLimitError(first.body);
  if (a.limit) return a.limit;
  if (!a.cap) return 0;
  const second = await post(a.cap);
  if (second.status < 400) return a.cap;                    // prompt + cap fit: the window is at least the cap
  return parseLimitError(second.body).limit ?? 0;
}

/** Probe an OpenAI-compatible endpoint (and remember the answer). */
export async function discoverContextLimit(o: { baseUrl: string; model: string; apiKey?: string; headers?: Record<string, string>; timeoutMs?: number }): Promise<number> {
  const known = knownContextLimit(o.baseUrl, o.model);
  if (known) return known;
  const url = o.baseUrl.replace(/\/+$/, "") + "/chat/completions";
  const post: Post = async (maxTokens) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}), ...(o.headers ?? {}) },
      body: JSON.stringify({ model: o.model, messages: [{ role: "user", content: "Reply OK." }], max_tokens: maxTokens, stream: false }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 90_000),
    });
    return { status: r.status, body: await r.text() };
  };
  try {
    const n = await probeContextLimit(post);
    if (n > 0) rememberContextLimit(o.baseUrl, o.model, n);
    return n;
  } catch { return 0; }
}
