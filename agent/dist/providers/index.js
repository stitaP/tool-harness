import { log } from "../util/log.js";
import { sleep, isAbort } from "../util/misc.js";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAIProvider } from "./openai.js";
import { ReactAdapter } from "./react.js";
import { DuoServer, ModelServer, RouterProvider } from "./router.js";
import { ProviderError } from "./types.js";
export * from "./types.js";
export { OpenAIProvider } from "./openai.js";
export { AnthropicProvider } from "./anthropic.js";
export { ReactAdapter, FunctionProvider } from "./react.js";
export { RouterProvider, ModelServer } from "./router.js";
/** Native tool calling first; permanently switch to ReAct if the server rejects tools. */
export class AutoToolProvider {
    inner;
    react;
    useReact = false;
    constructor(inner) {
        this.inner = inner;
        this.react = new ReactAdapter(inner);
    }
    get id() { return `auto:${this.inner.id}`; }
    get model() { return this.inner.model; }
    get contextWindow() { return this.inner.contextWindow; }
    ensureContext() { return this.inner.ensureContext?.() ?? Promise.resolve(this.contextWindow); }
    get mode() { return this.useReact ? "react" : "native"; }
    async chat(req) {
        if (this.useReact || !req.tools?.length)
            return (this.useReact ? this.react : this.inner).chat(req);
        try {
            return await this.inner.chat(req);
        }
        catch (e) {
            if (e instanceof ProviderError && e.kind === "tools_unsupported") {
                log.warn(`model ${this.inner.model} rejected native tools; switching to ReAct text protocol`);
                this.useReact = true;
                return this.react.chat(req);
            }
            throw e;
        }
    }
}
/** Retries with backoff, then walks the fallback chain. */
/** Waits after a 429: 15 s, 30 s, then a minute at a time (~5 min in all) before the attempt gives up. */
export const RATE_WAITS = [15_000, 30_000, 60_000, 60_000, 60_000, 60_000];
/** One pause per model endpoint, shared by every session in this process: a 429 on a key pauses all its users. */
export const throttle = {
    until: new Map(),
    hold(key, ms) { this.until.set(key, Math.max(this.until.get(key) ?? 0, Date.now() + ms)); },
    async wait(key, signal) { const t = (this.until.get(key) ?? 0) - Date.now(); if (t > 0)
        await sleep(t, signal); },
};
const gateKey = (p) => p.id ?? p.model ?? "";
export class ResilientProvider {
    chain;
    retries;
    onEvent;
    telemetry;
    baseUrls;
    active = 0;
    constructor(chain, retries = 3, onEvent, telemetry, baseUrls) {
        this.chain = chain;
        this.retries = retries;
        this.onEvent = onEvent;
        this.telemetry = telemetry;
        this.baseUrls = baseUrls;
        if (!chain.length)
            throw new Error("no model configured");
    }
    get id() { return this.chain[this.active].id; }
    get model() { return this.chain[this.active].model; }
    get contextWindow() { return this.chain[this.active].contextWindow; }
    ensureContext() { return this.chain[this.active].ensureContext?.() ?? Promise.resolve(this.contextWindow); }
    async chat(req) {
        let lastErr;
        for (let p = this.active; p < this.chain.length; p++) {
            const prov = this.chain[p];
            const baseUrl = this.baseUrls?.[p] ?? "";
            let waited = 0, limited = 0;
            for (let attempt = 0; attempt <= this.retries; attempt++) {
                const t0 = Date.now();
                this.telemetry?.startOutcall(prov.model, baseUrl);
                try {
                    await throttle.wait(gateKey(prov), req.signal);
                    const r = await prov.chat(req);
                    this.telemetry?.finishOutcall({
                        model: r.model || prov.model, baseUrl, ok: true, status: 200, ms: Date.now() - t0,
                        inputTokens: r.usage?.input ?? 0, cachedTokens: r.timings?.cacheTokens ?? 0, outputTokens: r.usage?.output ?? 0,
                        toolCalls: r.toolCalls?.length ?? 0, genTps: r.timings?.genTps, genMs: r.timings?.genMs,
                        promptTps: r.timings?.promptTps, promptTokens: r.timings?.promptTokens,
                    });
                    if (p !== this.active) {
                        this.onEvent?.(`switched to fallback model ${prov.model}`);
                    }
                    return r;
                }
                catch (e) {
                    const pe = e instanceof ProviderError ? e : new ProviderError(String(e?.message ?? e), "network");
                    this.telemetry?.finishOutcall({
                        model: prov.model, baseUrl, ok: false, status: pe.status ?? (pe.kind === "rate_limit" ? 429 : undefined),
                        rateLimited: pe.kind === "rate_limit", error: pe.message, ms: Date.now() - t0,
                    });
                    if (isAbort(e) || req.signal?.aborted)
                        throw e;
                    lastErr = e;
                    if (pe.kind === "context_length" || pe.kind === "bad_request" || pe.kind === "bad_tool_call")
                        throw pe;
                    // a model that is (re)loading, or a local server that is restarting (a 30B GGUF takes 1–3 min), gets 5 minutes before we give up
                    const loading = (pe.status === 503 && /still loading/.test(pe.message)) || (pe.kind === "network" && /ECONNREFUSED/.test(pe.message));
                    if (loading && waited < 300_000) {
                        const w = pe.retryAfterMs ?? 5000;
                        waited += w;
                        attempt--;
                        this.onEvent?.("model server is loading; waiting");
                        await sleep(w, req.signal);
                        continue;
                    }
                    // a GPU compute error repeats with the same prompt: retry once after a pause, then let the agent shrink the prompt
                    if (pe.kind === "compute") {
                        if (attempt >= 1)
                            throw pe;
                        this.onEvent?.("GPU compute error; retrying in 4s");
                        await sleep(4000, req.signal);
                        continue;
                    }
                    // a rate limit is a per-minute allowance: wait it out inside this request (15 s, 30 s, then a minute at a time,
                    // about 5 minutes in all) and pause every session on the same endpoint, instead of failing the card after 7 s and
                    // starting it again from scratch, which spends more requests (GridSight on NVIDIA, 2026-11-29)
                    if (pe.kind === "rate_limit" && limited < RATE_WAITS.length) {
                        const w = Math.max(pe.retryAfterMs ?? 0, RATE_WAITS[limited++]);
                        throttle.hold(gateKey(prov), w);
                        log.warn(`rate limited on ${prov.model}; waiting ${Math.round(w / 1000)}s (${limited}/${RATE_WAITS.length})`);
                        this.onEvent?.(`rate limited; waiting ${Math.round(w / 1000)}s`);
                        attempt--;
                        await sleep(w, req.signal);
                        continue;
                    }
                    if (!pe.retryable || attempt === this.retries)
                        break;
                    const wait = Math.min(pe.retryAfterMs ?? 1000 * 2 ** attempt, 30_000);
                    log.warn(`model call failed (${pe.kind}), retry ${attempt + 1}/${this.retries} in ${wait}ms: ${pe.message.slice(0, 200)}`);
                    this.onEvent?.(`model error (${pe.kind}); retrying in ${Math.round(wait / 1000)}s`);
                    await sleep(wait, req.signal);
                }
            }
            if (p + 1 < this.chain.length) {
                log.warn(`falling back from ${prov.model} to ${this.chain[p + 1].model}`);
                this.onEvent?.(`falling back to ${this.chain[p + 1].model}`);
            }
        }
        throw lastErr;
    }
}
export function buildProvider(mc, cfg) {
    const apiKey = mc.api_key ?? cfg.secret(mc.api_key_env);
    let base;
    switch (mc.provider) {
        case "anthropic":
            base = new AnthropicProvider({ baseUrl: mc.base_url || undefined, model: mc.name, apiKey, contextWindow: mc.context_window, maxOutputTokens: mc.max_output_tokens, temperature: mc.temperature, headers: mc.headers });
            break;
        case "openai":
        case "openai-compatible":
        case "ollama":
        case "llamacpp":
        case "lmstudio":
        case "vllm":
        case "openrouter":
        case "azure":
            base = new OpenAIProvider({ baseUrl: mc.base_url, model: mc.name, apiKey, contextWindow: typeof mc.context_window === "number" ? mc.context_window : undefined, contextAuto: mc.context_window === "auto", contextBudget: Number(mc.context_budget ?? 0) || undefined, maxOutputTokens: mc.max_output_tokens, temperature: mc.temperature, headers: mc.headers, extraBody: mc.extra_body, timeoutMs: mc.request_timeout ? mc.request_timeout * 1000 : undefined });
            break;
        default:
            throw new Error(`unknown model provider "${mc.provider}" (use openai or anthropic)`);
    }
    if (mc.tool_mode === "react")
        return new ReactAdapter(base);
    if (mc.tool_mode === "native")
        return base;
    return new AutoToolProvider(base);
}
export function buildMainProvider(cfg, onEvent, override, telemetry) {
    const main = { ...cfg.data.model, ...override };
    const models = [main, ...(cfg.data.fallback_models ?? [])].map((m) => ({ ...cfg.data.model, ...m }));
    const chain = models.map((m) => buildProvider(m, cfg));
    const baseUrls = models.map((m) => m.base_url ?? "");
    const resilient = new ResilientProvider(chain, cfg.data.agent.retries, onEvent, telemetry, baseUrls);
    if (cfg.data.router?.enabled && !override) {
        const makeInner = cfg.data.router.resident
            ? (_tier, port, name, ctx) => buildProvider({ ...cfg.data.model, base_url: `http://127.0.0.1:${port}/v1`, name, ...(ctx ? { context_window: ctx } : {}) }, cfg)
            : undefined;
        return new RouterProvider(resilient, modelServerFor(cfg), () => cfg.data.router, onEvent, makeInner);
    }
    return resilient;
}
const servers = new WeakMap();
/** One llama-server manager per config (all providers and sessions share the one GPU model). */
export function modelServerFor(cfg) {
    let s = servers.get(cfg);
    if (!s) {
        s = cfg.data.router?.resident ? new DuoServer(() => cfg.data.router, cfg.home) : new ModelServer(() => cfg.data.router, cfg.home);
        servers.set(cfg, s);
    }
    return s;
}
/** Auxiliary model for judge / compression / curator / titles — defaults to the main model. */
export function buildAuxProvider(cfg, telemetry) {
    const aux = cfg.data.aux ?? {};
    const mc = { ...cfg.data.model, ...aux, tool_mode: "native" };
    return new ResilientProvider([buildProvider(mc, cfg)], cfg.data.agent.retries, undefined, telemetry, [mc.base_url ?? ""]);
}
