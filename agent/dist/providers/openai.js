/**
 * OpenAI-compatible Chat Completions provider. Works with Ollama, llama.cpp
 * server, LM Studio, vLLM, LiteLLM, OpenRouter, Azure/enterprise gateways.
 */
import { request as httpRequest } from "node:http";
import { Readable } from "node:stream";
import { newId } from "../util/misc.js";
import { knownContextLimit, discoverContextLimit } from "./context-limit.js";
import { ProviderError, classifyHttpError, sseEvents, splitThinking, extractInlineToolCalls, } from "./types.js";
/**
 * Sleep watch. Node's timers count only time the computer is awake, so a request in flight when a Mac goes to sleep
 * waits out its whole timeout after waking, on a connection the server dropped hours ago: four swarm agents sat idle
 * for 10 min after a 6-hour sleep (PortalForge, 2026-12-09) while their cards showed "running". A wall-clock jump
 * means the computer slept: abort every request in flight so it fails as a network error and is retried at once.
 */
const inFlight = new Set();
let wallAt = Date.now(), watch;
export const SLEEP_JUMP_MS = 30_000;
/** Abort every request in flight (exported for tests; the watch calls it when the wall clock jumps). */
export function abortAfterSleep() { const n = inFlight.size; for (const f of [...inFlight])
    f(); return n; }
function watchSleep() {
    if (watch)
        return;
    wallAt = Date.now();
    watch = setInterval(() => { const now = Date.now(); const gap = now - wallAt; wallAt = now; if (gap > 5_000 + SLEEP_JUMP_MS && inFlight.size)
        abortAfterSleep(); }, 5_000);
    watch.unref?.();
}
/**
 * Tool-call arguments as sent back in history. Servers that render chat templates (llama.cpp --jinja) parse them
 * as JSON and reject the whole request otherwise, so one cut-off call in history would fail every later turn.
 * Invalid arguments are replaced by a small valid stand-in (the tool result already explains the failure).
 */
export function wireArgs(raw) {
    if (!raw)
        return "{}";
    try {
        JSON.parse(raw);
        return raw;
    }
    catch { /* replace */ }
    const path = /"path"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1];
    return JSON.stringify({ ...(path ? { path } : {}), _invalid_arguments: `not valid JSON (${raw.length} characters, cut off or malformed); this call was not executed` });
}
export function toOpenAIMessages(messages) {
    return messages.map((m) => {
        if (m.role === "assistant") {
            const o = { role: "assistant", content: m.content ?? "" };
            if (m.tool_calls?.length) {
                o.tool_calls = m.tool_calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: wireArgs(c.arguments) } }));
                if (!m.content)
                    o.content = null;
            }
            return o;
        }
        if (m.role === "tool")
            return { role: "tool", tool_call_id: m.tool_call_id, content: m.content ?? "" };
        const images = m.meta?.images ?? [];
        if (m.role === "user" && images.length) {
            return { role: "user", content: [{ type: "text", text: m.content ?? "" }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))] };
        }
        return { role: m.role, content: m.content ?? "" };
    });
}
/** llama.cpp's per-request `timings` object (predicted_* = generation, prompt_* = prefill). */
function serverTimings(t) {
    if (!t || !(t.predicted_n > 0) || !(t.predicted_per_second > 0))
        return undefined;
    return {
        genTps: t.predicted_per_second, promptTps: t.prompt_per_second > 0 ? t.prompt_per_second : undefined, genTokens: t.predicted_n, genMs: t.predicted_ms ?? 0,
        cacheTokens: typeof t.cache_n === "number" ? t.cache_n : undefined, promptTokens: typeof t.prompt_n === "number" ? t.prompt_n : undefined,
    };
}
/** Plain http:// to loopback, private-LAN or .local hosts (no proxy, no TLS). */
export function isLocalHttp(url) {
    let u;
    try {
        u = new URL(url);
    }
    catch {
        return false;
    }
    if (u.protocol !== "http:")
        return false;
    const h = u.hostname.replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "::1" || h.endsWith(".local") || h.endsWith(".localhost") ||
        /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "host.docker.internal";
}
function postLocal(url, headers, body, signal) {
    return new Promise((resolve, reject) => {
        // agent: false = a fresh connection per request. Node's default agent keeps sockets alive, but llama.cpp's server closes
        // idle connections after ~5 s, so the next request (e.g. the goal judge right after a reply) hit a dead socket: "socket hang up".
        const req = httpRequest(url, { method: "POST", agent: false, headers: { ...headers, connection: "close", "content-length": String(Buffer.byteLength(body)) }, signal }, (res) => {
            const h = new Headers();
            for (const [k, v] of Object.entries(res.headers))
                if (v != null)
                    h.set(k, Array.isArray(v) ? v.join(", ") : String(v));
            const status = res.statusCode ?? 500;
            const stream = status === 204 || status === 304 ? null : Readable.toWeb(res);
            resolve(new Response(stream, { status, statusText: res.statusMessage, headers: h }));
        });
        req.on("error", reject);
        req.end(body);
    });
}
export class OpenAIProvider {
    o;
    id;
    model;
    ctxFixed;
    noStreamOptions = false;
    ctxChecked = 0;
    ctxProbe = null;
    constructor(o) {
        this.o = o;
        this.model = o.model;
        // context_window: auto with a context_budget: until the endpoint has said its window (a probe can fail while it is
        // overloaded — kimi, 2026-12-06), work with the budget the owner chose, not a 32k guess that starves the agent
        this.ctxFixed = o.contextWindow ?? (o.contextAuto && o.contextBudget && o.contextBudget > 0 ? o.contextBudget : 32768);
        this.id = `openai:${o.model}@${o.baseUrl}`;
        void this.detectContext();
    }
    /** The window the harness works with: the endpoint's real one when `auto` found it, capped by context_budget. */
    get contextWindow() {
        const found = this.o.contextAuto ? knownContextLimit(this.o.baseUrl, this.o.model) : 0;
        const w = found || this.ctxFixed;
        return this.o.contextBudget && this.o.contextBudget > 0 ? Math.min(w, this.o.contextBudget) : w;
    }
    set contextWindow(n) { this.ctxFixed = n; }
    /** context_window: auto on a remote endpoint — find the real window once (cached 7 days per endpoint+model). */
    ensureContext() {
        if (!this.o.contextAuto || isLocalHttp(this.o.baseUrl))
            return Promise.resolve(this.contextWindow);
        if (knownContextLimit(this.o.baseUrl, this.o.model))
            return Promise.resolve(this.contextWindow);
        this.ctxProbe ??= discoverContextLimit({ baseUrl: this.o.baseUrl, model: this.o.model, apiKey: this.o.apiKey, headers: this.o.headers }).finally(() => { this.ctxProbe = null; });
        return this.ctxProbe.then(() => this.contextWindow);
    }
    /** A local llama.cpp server decides its context size at start (e.g. `--fit`); use what it actually runs with,
     * not the config value, so the stats and autocompaction match. Re-checked at most once a minute. */
    async detectContext() {
        if (!isLocalHttp(this.o.baseUrl))
            return this.o.contextAuto ? this.ensureContext() : this.contextWindow;
        if (Date.now() - this.ctxChecked < 60_000)
            return this.contextWindow;
        this.ctxChecked = Date.now();
        try {
            const r = await fetch(this.o.baseUrl.replace(/\/v1\/?$/, "").replace(/\/+$/, "") + "/props", { signal: AbortSignal.timeout(2000) });
            if (r.ok) {
                const j = await r.json();
                const n = Number(j?.default_generation_settings?.n_ctx ?? j?.n_ctx);
                if (n > 0)
                    this.ctxFixed = n;
            }
        }
        catch { /* not llama.cpp, or not up yet: keep the configured value */ }
        return this.contextWindow;
    }
    /**
     * A reasoning model (Flint, Qwen3 thinking, DeepSeek-R1 style) spends output tokens on its reasoning before the answer.
     * A caller with a small cap (the goal judge asks for 300 tokens) then gets reasoning and no answer (finish_reason length):
     * that reply is retried once with room for both, so callers need not know which models reason.
     */
    async chat(req) {
        const r = await this.chatOnce(req);
        const cap = req.maxTokens ?? this.o.maxOutputTokens;
        if (cap && r.finishReason === "length" && !r.content.trim() && !r.toolCalls.length && (r.reasoning ?? "").trim() && !req.signal?.aborted) {
            return this.chatOnce({ ...req, maxTokens: cap + Math.max(2048, cap) });
        }
        // … and the same when the thinking used up the limit just as a tool call began: the call was cut after a few dozen
        // characters, not because its arguments were big (nemotron-3-ultra, pixel4a-lab US0234 2026-12-09: eight replies in a
        // row of ~8,000 thinking tokens and a 129-character write_file; "split the file" could never help)
        const last = r.toolCalls.at(-1);
        if (cap && r.finishReason === "length" && last && last.arguments.length < 2000 && (r.reasoning ?? "").length > 4 * last.arguments.length + 2000 && !req.signal?.aborted) {
            return this.chatOnce({ ...req, maxTokens: cap + Math.max(4096, cap) });
        }
        return r;
    }
    async chatOnce(req) {
        void this.detectContext(); // the server may have restarted with another size
        const stream = req.stream !== false;
        const body = {
            model: this.o.model,
            messages: toOpenAIMessages(req.messages),
            temperature: req.temperature ?? this.o.temperature ?? 0.3,
            stream,
            ...this.o.extraBody,
        };
        const maxT = req.maxTokens ?? this.o.maxOutputTokens;
        if (maxT)
            body.max_tokens = maxT;
        if (req.tools?.length) {
            body.tools = req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
            body.tool_choice = "auto";
        }
        if (req.stop?.length)
            body.stop = req.stop;
        if (req.effort)
            applyEffort(body, req.effort, this.o.baseUrl);
        if (req.thinkingBudget !== undefined && req.thinkingBudget >= 0 && isLocalHttp(this.o.baseUrl))
            body.thinking_budget_tokens = req.thinkingBudget;
        if (req.schema)
            body.response_format = { type: "json_schema", json_schema: { name: req.schema.name, schema: req.schema.schema, strict: true } };
        else if (req.json)
            body.response_format = { type: "json_object" };
        if (stream && !this.noStreamOptions)
            body.stream_options = { include_usage: true };
        const idle = {};
        const reqStartAt = Date.now();
        // local TokenWing/llama-server: name the chat so --cache-disk restores its saved prompt state (never sent to remote APIs)
        const res = await this.post(body, req.signal, idle, req.conversation && isLocalHttp(this.o.baseUrl) ? { "X-Conversation-Id": req.conversation } : undefined);
        // a remote server streams steadily once it starts; a local CPU server may pause for a long prefill
        const idleMs = isLocalHttp(this.o.baseUrl) ? (this.o.timeoutMs ?? 600_000) : Math.min(this.o.timeoutMs ?? 600_000, 240_000);
        idle.arm?.(this.o.timeoutMs ?? 600_000); // the first piece may take long (queue, prefill); gaps after it may not
        if (!res.ok) {
            idle.clear?.();
            const text = await res.text().catch(() => "");
            if (res.status === 400 && body.stream_options && /stream_options/i.test(text)) {
                this.noStreamOptions = true;
                return this.chat(req);
            }
            if (res.status === 400 && body.response_format && /response_format/i.test(text)) {
                return this.chat({ ...req, json: false, schema: undefined });
            }
            throw classifyHttpError(res.status, text, res.headers.get("retry-after"));
        }
        let out;
        try {
            out = stream ? await this.readStream(res, req, () => idle.arm?.(idleMs), reqStartAt) : await this.readJson(res, reqStartAt);
        }
        catch (e) {
            if (idle.slept?.())
                throw new ProviderError(`cannot reach model server at ${this.o.baseUrl}: the connection was lost while the computer slept`, "network");
            if (idle.timedOut?.())
                throw new ProviderError(`model server stopped sending for ${Math.round(idleMs / 1000)} s in the middle of an answer`, "server");
            throw e;
        }
        finally {
            idle.clear?.();
        }
        return this.finish(out, req);
    }
    /**
     * `idle` gets a re-armable timer: the request timeout covers the wait for the answer to start, and while it streams
     * each piece re-arms it, so a long but steady answer is not cut off. With one fixed timeout over the whole stream, a
     * remote model writing a long file was cut at 600 s and retried from scratch three times (DineFlow US0414, 2026-11-26).
     */
    async post(body, signal, idle, extraHeaders) {
        const url = this.o.baseUrl.replace(/\/+$/, "") + "/chat/completions";
        const headers = { "content-type": "application/json", ...this.o.headers, ...extraHeaders };
        if (this.o.apiKey)
            headers.authorization = `Bearer ${this.o.apiKey}`;
        const timeoutMs = this.o.timeoutMs ?? 600_000;
        const ctl = new AbortController();
        let timer, timedOut = false, slept = false;
        // not unref'd: while a slow remote model is still thinking, this timer is what keeps a CLI process alive (with unref the
        // process exited mid-request: "unsettled top-level await", kanban goldfish 2026-11-27)
        const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms); };
        arm(timeoutMs);
        const onSleep = () => { slept = true; ctl.abort(); };
        inFlight.add(onSleep);
        watchSleep();
        if (idle) {
            idle.arm = arm;
            idle.clear = () => { clearTimeout(timer); inFlight.delete(onSleep); };
            idle.timedOut = () => timedOut;
            idle.slept = () => slept;
        }
        const timeout = { get aborted() { return timedOut; } };
        const sig = signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal;
        try {
            // Node's fetch (undici) aborts any response whose headers take longer than 300 s, regardless of
            // our own timeout. A local model on CPU can spend longer than that on prompt prefill, so plain-HTTP
            // model servers on this machine or the LAN go through node:http, bounded only by `timeoutMs`.
            if (isLocalHttp(url)) {
                const r = await postLocal(url, headers, JSON.stringify(body), sig);
                if (!idle)
                    inFlight.delete(onSleep);
                return r;
            }
            const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: sig });
            if (!idle)
                inFlight.delete(onSleep);
            return r;
        }
        catch (e) {
            if (signal?.aborted)
                throw Object.assign(new Error("interrupted"), { name: "AbortError" });
            inFlight.delete(onSleep);
            clearTimeout(timer); // a failed request must not leave its timer holding the process open
            if (slept)
                throw new ProviderError(`cannot reach model server at ${url}: the connection was lost while the computer slept`, "network");
            if (timeout.aborted)
                throw new ProviderError(`model server at ${url} did not answer within ${Math.round(timeoutMs / 1000)} s (raise model.request_timeout for slow local models)`, "server");
            throw new ProviderError(`cannot reach model server at ${url}: ${e?.cause?.code ?? e?.message ?? e}`, "network");
        }
    }
    async readJson(res, reqStartAt = Date.now()) {
        const j = await res.json();
        const choice = j.choices?.[0] ?? {};
        const msg = choice.message ?? {};
        const usage = { input: j.usage?.prompt_tokens ?? 0, output: j.usage?.completion_tokens ?? 0 };
        const cached = j.usage?.prompt_tokens_details?.cached_tokens;
        let timings = serverTimings(j.timings);
        const elapsed = Math.max(1, Date.now() - reqStartAt);
        if (!timings && (usage.output > 0 || usage.input > 0)) {
            timings = {
                genTps: usage.output > 0 ? usage.output / (elapsed / 1000) : 0,
                genTokens: usage.output,
                genMs: elapsed,
                ...(usage.input > 0 ? { promptTps: usage.input / (elapsed / 1000), promptTokens: usage.input } : {}),
                ...(typeof cached === "number" ? { cacheTokens: cached } : {}),
            };
        }
        return {
            content: msg.content ?? "",
            reasoning: msg.reasoning_content ?? msg.reasoning ?? "",
            toolCalls: (msg.tool_calls ?? []).map((c) => ({ id: c.id || newId("call_"), name: c.function?.name ?? "", arguments: typeof c.function?.arguments === "string" ? c.function.arguments : JSON.stringify(c.function?.arguments ?? {}) })),
            usage,
            finishReason: choice.finish_reason ?? "stop",
            model: j.model ?? this.model,
            timings,
        };
    }
    async readStream(res, req, onPiece, reqStartAt = Date.now()) {
        let content = "", reasoning = "", finishReason = "stop", model = this.model;
        const usage = { input: 0, output: 0 };
        let cachedTokens;
        const calls = [];
        let inThink = false;
        let timings, firstAt = 0, lastAt = 0;
        for await (const ev of sseEvents(res, req.signal)) {
            onPiece?.();
            if (ev.data === "[DONE]")
                break;
            let j;
            try {
                j = JSON.parse(ev.data);
            }
            catch {
                continue;
            }
            if (j.error)
                throw new ProviderError(`model error: ${JSON.stringify(j.error).slice(0, 400)}`, "server");
            if (j.model)
                model = j.model;
            if (j.usage) {
                usage.input = j.usage.prompt_tokens ?? usage.input;
                usage.output = j.usage.completion_tokens ?? usage.output;
                if (typeof j.usage.prompt_tokens_details?.cached_tokens === "number")
                    cachedTokens = j.usage.prompt_tokens_details.cached_tokens;
            }
            if (j.timings)
                timings = serverTimings(j.timings) ?? timings;
            const ch = j.choices?.[0];
            if (!ch)
                continue;
            if (ch.delta && Object.keys(ch.delta).length) {
                lastAt = Date.now();
                firstAt ||= lastAt;
            }
            const d = ch.delta ?? {};
            const r = d.reasoning_content ?? d.reasoning;
            if (r) {
                reasoning += r;
                req.onReasoning?.(r);
            }
            if (d.content) {
                content += d.content;
                // don't stream <think> blocks or inline tool-call markup to the user
                let piece = d.content;
                if (piece.includes("<think>"))
                    inThink = true;
                if (!inThink && !content.includes("<tool_call>") && !content.includes("<function="))
                    req.onToken?.(piece);
                if (piece.includes("</think>"))
                    inThink = false;
            }
            for (const tc of d.tool_calls ?? []) {
                const i = tc.index ?? calls.length;
                calls[i] ??= { id: "", name: "", arguments: "" };
                if (tc.id)
                    calls[i].id = tc.id;
                if (tc.function?.name)
                    calls[i].name += tc.function.name;
                if (tc.function?.arguments)
                    calls[i].arguments += typeof tc.function.arguments === "string" ? tc.function.arguments : JSON.stringify(tc.function.arguments);
            }
            if (ch.finish_reason)
                finishReason = ch.finish_reason;
        }
        // servers without llama.cpp timings: tokens over stream duration + prefill throughput estimate
        if (!timings && (usage.output > 1 || usage.input > 0)) {
            const genMs = lastAt > firstAt ? lastAt - firstAt : Math.max(1, Date.now() - reqStartAt);
            const prefillMs = firstAt > reqStartAt ? firstAt - reqStartAt : genMs;
            timings = {
                genTps: usage.output > 1 && lastAt > firstAt ? (usage.output - 1) / (genMs / 1000) : (usage.output > 0 ? usage.output / (genMs / 1000) : 0),
                genTokens: usage.output,
                genMs,
                ...(usage.input > 0 ? { promptTps: usage.input / (Math.max(1, prefillMs) / 1000), promptTokens: usage.input } : {}),
                ...(typeof cachedTokens === "number" ? { cacheTokens: cachedTokens } : {}),
            };
        }
        return { content, reasoning, toolCalls: calls.filter(Boolean).map((c) => ({ ...c, id: c.id || newId("call_") })), usage, finishReason, model, timings };
    }
    finish(o, req) {
        const { content, reasoning } = splitThinking(o.content ?? "");
        let toolCalls = o.toolCalls;
        let text = content;
        if (!toolCalls.length && req.tools?.length) {
            const inline = extractInlineToolCalls(content, req.tools.map((t) => t.name), req.tools);
            if (inline.calls.length) {
                toolCalls = inline.calls.map((c) => ({ id: newId("call_"), ...c }));
                text = inline.rest;
            }
        }
        return { content: text, toolCalls, usage: o.usage, finishReason: o.finishReason, model: o.model, reasoning: [o.reasoning, reasoning].filter(Boolean).join("\n") || undefined, timings: o.timings };
    }
}
/**
 * /effort for OpenAI-compatible servers. Local servers (llama.cpp, Ollama, LM Studio, vLLM) switch a reasoning model's
 * thinking with the chat template (`enable_thinking`, Qwen3 and similar); `reasoning_effort` is the OpenAI field
 * (o-series, gpt-oss) and is only sent to remote servers, which reject unknown values less often than they ignore them.
 */
export function applyEffort(body, effort, baseUrl) {
    const local = isLocalHttp(baseUrl);
    const thinking = effort !== "off";
    if (local) {
        body.chat_template_kwargs = { ...(body.chat_template_kwargs ?? {}), enable_thinking: thinking };
        if (thinking)
            body.reasoning_effort = effort === "xhigh" || effort === "max" ? "high" : effort;
        return;
    }
    body.reasoning_effort = effort === "off" ? "minimal" : effort === "xhigh" || effort === "max" ? "high" : effort;
}
