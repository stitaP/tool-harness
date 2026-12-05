/**
 * Per-model API telemetry: tracks outbound calls (outcalls), inbound requests & responses (incalls),
 * token consumption rate, agent generation rate, cache hits, rate limits (429), and errors.
 * Persisted in StateDB under kind "api_telemetry" so counts survive restarts.
 */
import type { Runtime } from "./runtime.js";
export type ProviderKind = "nvidia" | "openrouter" | "local" | "anthropic" | "openai";
export interface ApiTelemetryEntry {
    key: string;
    model: string;
    base_url: string;
    provider_kind: ProviderKind;
    outcalls: number;
    outcalls_ok: number;
    rate_limited: number;
    errors: number;
    incalls_inbound: number;
    incalls_responses: number;
    incalls_tool_calls: number;
    input_tokens: number;
    cached_tokens: number;
    output_tokens: number;
    gen_ms: number;
    prompt_ms: number;
    latency_ms_sum: number;
    last_gen_tps: number | null;
    last_consume_tps: number | null;
    last_ms: number | null;
    last_status: number | null;
    last_error: string | null;
    last_at: number | null;
}
export declare function detectProviderKind(baseUrl?: string, model?: string): ProviderKind;
export declare function telemetryKey(model: string, baseUrl?: string): string;
export declare class ApiTelemetry {
    private rt;
    private entries;
    private inFlight;
    private samples;
    private dirty;
    private flushTimer;
    constructor(rt: Runtime);
    private entry;
    private markDirty;
    flush(): void;
    /** Record start of an outbound model API call. Returns the telemetry key. */
    startOutcall(model: string, baseUrl?: string): string;
    /** Record completion of an outbound model API call. */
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
    /** Record an inbound API call to /v1/chat/completions. */
    recordInbound(model: string): void;
    reset(): void;
    snapshot(): {
        at: number;
        totals: {
            gen_tps: number | null;
            consume_tps: number | null;
            outcalls: number;
            outcalls_ok: number;
            rate_limited: number;
            errors: number;
            in_flight: number;
            incalls_total: number;
            incalls_inbound: number;
            incalls_responses: number;
            incalls_tool_calls: number;
            input_tokens: number;
            cached_tokens: number;
            output_tokens: number;
            gen_tpm: number;
            consume_tpm: number;
            gen_ms: number;
            prompt_ms: number;
        };
        models: {
            in_flight: number;
            incalls_total: number;
            gen_tps: number | null;
            consume_tps: number | null;
            gen_tpm: number;
            consume_tpm: number;
            avg_ms: number | null;
            cache_hit_pct: number | null;
            key: string;
            model: string;
            base_url: string;
            provider_kind: ProviderKind;
            outcalls: number;
            outcalls_ok: number;
            rate_limited: number;
            errors: number;
            incalls_inbound: number;
            incalls_responses: number;
            incalls_tool_calls: number;
            input_tokens: number;
            cached_tokens: number;
            output_tokens: number;
            gen_ms: number;
            prompt_ms: number;
            latency_ms_sum: number;
            last_gen_tps: number | null;
            last_consume_tps: number | null;
            last_ms: number | null;
            last_status: number | null;
            last_error: string | null;
            last_at: number | null;
        }[];
    };
}
