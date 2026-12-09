import type { Msg } from "../state/db.js";
import { type ChatRequest, type ChatResponse, type Provider } from "./types.js";
export declare const SLEEP_JUMP_MS = 30000;
/** Abort every request in flight (exported for tests; the watch calls it when the wall clock jumps). */
export declare function abortAfterSleep(): number;
export interface OpenAIOptions {
    baseUrl: string;
    model: string;
    apiKey?: string;
    contextWindow?: number;
    /** context_window: auto — ask the endpoint for its real window (providers/context-limit.ts); contextWindow is the fallback */
    contextAuto?: boolean;
    /** an upper bound on the window the harness uses (context_budget), e.g. to keep prompts fast; 0 = the whole window */
    contextBudget?: number;
    maxOutputTokens?: number;
    temperature?: number;
    headers?: Record<string, string>;
    extraBody?: Record<string, any>;
    timeoutMs?: number;
}
/**
 * Tool-call arguments as sent back in history. Servers that render chat templates (llama.cpp --jinja) parse them
 * as JSON and reject the whole request otherwise, so one cut-off call in history would fail every later turn.
 * Invalid arguments are replaced by a small valid stand-in (the tool result already explains the failure).
 */
export declare function wireArgs(raw: string | undefined): string;
export declare function toOpenAIMessages(messages: Msg[]): any[];
/** Plain http:// to loopback, private-LAN or .local hosts (no proxy, no TLS). */
export declare function isLocalHttp(url: string): boolean;
export declare class OpenAIProvider implements Provider {
    private o;
    readonly id: string;
    readonly model: string;
    private ctxFixed;
    private noStreamOptions;
    private ctxChecked;
    private ctxProbe;
    constructor(o: OpenAIOptions);
    /** The window the harness works with: the endpoint's real one when `auto` found it, capped by context_budget. */
    get contextWindow(): number;
    set contextWindow(n: number);
    /** context_window: auto on a remote endpoint — find the real window once (cached 7 days per endpoint+model). */
    ensureContext(): Promise<number>;
    /** A local llama.cpp server decides its context size at start (e.g. `--fit`); use what it actually runs with,
     * not the config value, so the stats and autocompaction match. Re-checked at most once a minute. */
    detectContext(): Promise<number>;
    /**
     * A reasoning model (Flint, Qwen3 thinking, DeepSeek-R1 style) spends output tokens on its reasoning before the answer.
     * A caller with a small cap (the goal judge asks for 300 tokens) then gets reasoning and no answer (finish_reason length):
     * that reply is retried once with room for both, so callers need not know which models reason.
     */
    chat(req: ChatRequest): Promise<ChatResponse>;
    private chatOnce;
    /**
     * `idle` gets a re-armable timer: the request timeout covers the wait for the answer to start, and while it streams
     * each piece re-arms it, so a long but steady answer is not cut off. With one fixed timeout over the whole stream, a
     * remote model writing a long file was cut at 600 s and retried from scratch three times (DineFlow US0414, 2026-11-26).
     */
    private post;
    private readJson;
    private readStream;
    private finish;
}
/**
 * /effort for OpenAI-compatible servers. Local servers (llama.cpp, Ollama, LM Studio, vLLM) switch a reasoning model's
 * thinking with the chat template (`enable_thinking`, Qwen3 and similar); `reasoning_effort` is the OpenAI field
 * (o-series, gpt-oss) and is only sent to remote servers, which reject unknown values less often than they ignore them.
 */
export declare function applyEffort(body: any, effort: NonNullable<ChatRequest["effort"]>, baseUrl: string): void;
