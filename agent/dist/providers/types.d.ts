import type { Msg, ToolCall } from "../state/db.js";
export interface ToolSchema {
    name: string;
    description: string;
    parameters: any;
}
export interface ChatRequest {
    messages: Msg[];
    tools?: ToolSchema[];
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    onToken?: (t: string) => void;
    onReasoning?: (t: string) => void;
    stop?: string[];
    /** ask for a JSON object reply (judge/curator); providers do best effort */
    json?: boolean;
    /** schema-constrained reply: the server only lets the model produce JSON that matches `schema` (llama-server grammar; Anthropic output_config.format). Takes precedence over `json`. */
    schema?: {
        name: string;
        schema: any;
    };
    stream?: boolean;
    /** model router: require this tier for the request (kanban workers and reviewers) */
    tier?: "fast" | "strong";
    /** model router: use this tier unless the turn is going badly (then it escalates) */
    prefer?: "fast" | "strong";
    /** reasoning effort chosen with /effort; unset = the model's default */
    effort?: "off" | "low" | "medium" | "high" | "xhigh" | "max";
    /** Cap a reasoning model's thinking for this call (tokens), e.g. a JSON verdict needs little. Sent to local llama.cpp servers
     * (`thinking_budget_tokens`, which ends the thinking and forces the answer); other servers ignore the field's absence. */
    thinkingBudget?: number;
    /** The agent session this call belongs to: sent as X-Conversation-Id to local servers, so TokenWing's --cache-disk
     * restores that chat's prompt state when the harness switches between sessions instead of reading it all again. */
    conversation?: string;
}
export interface ChatResponse {
    content: string;
    toolCalls: ToolCall[];
    usage: {
        input: number;
        output: number;
    };
    finishReason: string;
    model: string;
    reasoning?: string;
    /** generation speed: llama.cpp `timings` when the server sends them, otherwise measured from the stream */
    /** cacheTokens: prompt tokens reused from the server's cache; promptTokens: prompt tokens actually computed (llama.cpp) */
    timings?: {
        genTps: number;
        promptTps?: number;
        genTokens: number;
        genMs: number;
        cacheTokens?: number;
        promptTokens?: number;
    };
}
export interface Provider {
    readonly id: string;
    readonly model: string;
    readonly contextWindow: number;
    chat(req: ChatRequest): Promise<ChatResponse>;
    /** find the real context window first when it is configured as `auto` (resolves to the window to use) */
    ensureContext?(): Promise<number>;
}
export type ErrorKind = "rate_limit" | "context_length" | "auth" | "server" | "network" | "bad_request" | "tools_unsupported" | "aborted" | "bad_tool_call" | "compute";
export declare class ProviderError extends Error {
    readonly kind: ErrorKind;
    readonly status?: number | undefined;
    readonly retryAfterMs?: number | undefined;
    constructor(message: string, kind: ErrorKind, status?: number | undefined, retryAfterMs?: number | undefined);
    get retryable(): boolean;
}
export declare function classifyHttpError(status: number, body: string, retryAfter?: string | null): ProviderError;
/** Async iterator over SSE `data:` payloads from a fetch Response. */
export declare function sseEvents(res: Response, signal?: AbortSignal): AsyncGenerator<{
    event?: string;
    data: string;
}>;
/** Strip <think>…</think> blocks some local reasoning models emit inline. */
export declare function splitThinking(text: string): {
    content: string;
    reasoning: string;
};
export declare function extractInlineToolCalls(text: string, toolNames: string[], tools?: {
    name: string;
    parameters?: any;
}[]): {
    calls: {
        name: string;
        arguments: string;
    }[];
    rest: string;
};
