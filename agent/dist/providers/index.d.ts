import type { ConfigStore, ModelConfig } from "../config.js";
import { DuoServer, ModelServer } from "./router.js";
import { type ChatRequest, type ChatResponse, type Provider } from "./types.js";
export * from "./types.js";
export { OpenAIProvider } from "./openai.js";
export { AnthropicProvider } from "./anthropic.js";
export { ReactAdapter, FunctionProvider } from "./react.js";
export { RouterProvider, ModelServer } from "./router.js";
/** Native tool calling first; permanently switch to ReAct if the server rejects tools. */
export declare class AutoToolProvider implements Provider {
    private inner;
    private react;
    private useReact;
    constructor(inner: Provider);
    get id(): string;
    get model(): string;
    get contextWindow(): number;
    ensureContext(): Promise<number>;
    get mode(): "native" | "react";
    chat(req: ChatRequest): Promise<ChatResponse>;
}
/** Retries with backoff, then walks the fallback chain. */
/** Waits after a 429: 15 s, 30 s, then a minute at a time (~5 min in all) before the attempt gives up. */
export declare const RATE_WAITS: number[];
/** One pause per model endpoint, shared by every session in this process: a 429 on a key pauses all its users. */
export declare const throttle: {
    until: Map<string, number>;
    hold(key: string, ms: number): void;
    wait(key: string, signal?: AbortSignal): Promise<void>;
};
export interface ProviderTelemetryHook {
    startOutcall(model: string, baseUrl?: string): void;
    finishOutcall(o: {
        model: string;
        baseUrl?: string;
        ok: boolean;
        status?: number;
        error?: string;
        rateLimited?: boolean;
        ms?: number;
        inputTokens?: number;
        cachedTokens?: number;
        outputTokens?: number;
        toolCalls?: number;
        genTps?: number;
        genMs?: number;
        promptTps?: number;
        promptTokens?: number;
    }): void;
}
export declare class ResilientProvider implements Provider {
    private chain;
    private retries;
    private onEvent?;
    private telemetry?;
    private baseUrls?;
    active: number;
    constructor(chain: Provider[], retries?: number, onEvent?: ((msg: string) => void) | undefined, telemetry?: ProviderTelemetryHook | undefined, baseUrls?: string[] | undefined);
    get id(): string;
    get model(): string;
    get contextWindow(): number;
    ensureContext(): Promise<number>;
    chat(req: ChatRequest): Promise<ChatResponse>;
}
export declare function buildProvider(mc: ModelConfig, cfg: ConfigStore): Provider;
export declare function buildMainProvider(cfg: ConfigStore, onEvent?: (m: string) => void, override?: Partial<ModelConfig>, telemetry?: ProviderTelemetryHook): ResilientProvider;
/** One llama-server manager per config (all providers and sessions share the one GPU model). */
export declare function modelServerFor(cfg: ConfigStore): ModelServer | DuoServer;
/** Auxiliary model for judge / compression / curator / titles — defaults to the main model. */
export declare function buildAuxProvider(cfg: ConfigStore, telemetry?: ProviderTelemetryHook): Provider;
