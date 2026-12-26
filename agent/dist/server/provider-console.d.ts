/**
 * Provider Snippet Console (NVIDIA Build, OpenRouter, OpenAI-compatible):
 * Parses pasted website code snippets (Python OpenAI SDK, curl, JS fetch/OpenAI, or JSON),
 * saves API keys into .stitap/.env via ConfigStore.setSecret, executes a live verification request
 * with ApiTelemetry tracking, and configures/starts the main agent or a named agent.
 */
import type { Runtime } from "../runtime/runtime.js";
import { type ProviderKind } from "../runtime/api-telemetry.js";
export interface ParsedSnippet {
    provider_kind: ProviderKind;
    base_url: string;
    endpoint_url?: string;
    model: string;
    api_key?: string;
    api_key_placeholder: boolean;
    api_key_env_suggested: string;
    temperature?: number;
    max_tokens?: number;
    extra_body?: Record<string, any>;
    headers?: Record<string, string>;
    prompt?: string;
    raw_payload?: Record<string, any>;
    format: "python" | "curl" | "javascript" | "json" | "unknown";
}
/** The key a request will use: a model's own NVIDIA key when there is one, else the NVIDIA_API_KEY saved at the top of the
 *  console. Pasting NVIDIA's sample asked for NV_KEY_<MODEL>, so a new user's saved key was never used (2026-12-26). */
export declare function keyNameFor(rt: Runtime, kind: ProviderKind, name: string): string;
export declare function parseProviderSnippet(raw: string): ParsedSnippet;
export declare function listProviderKeys(rt: Runtime): {
    env_name: string;
    has_key: boolean;
    preview: string;
}[];
export declare function saveProviderKeys(rt: Runtime, keys: Record<string, string>): {
    saved: string[];
    keys: {
        env_name: string;
        has_key: boolean;
        preview: string;
    }[];
};
export interface ExecuteConsoleInput {
    snippet?: string;
    base_url?: string;
    endpoint_url?: string;
    model?: string;
    api_key?: string;
    api_key_env?: string;
    save_secret?: boolean;
    prompt?: string;
    raw_payload?: Record<string, any>;
    temperature?: number;
    max_tokens?: number;
    extra_body?: Record<string, any>;
    headers?: Record<string, string>;
    apply_mode?: "test_only" | "main" | "agent" | "main_and_start";
    agent_name?: string;
    swarm_enabled?: boolean;
    strengths?: string[];
    max_parallel?: number;
    context_window?: number;
    start_prompt?: string;
    skip_probe?: boolean;
}
export declare function executeProviderConsole(rt: Runtime, inp: ExecuteConsoleInput): Promise<{
    ok: boolean;
    provider_kind: ProviderKind;
    base_url: string;
    model: string;
    api_key_env: string;
    has_key: boolean;
    probe: {
        ok: boolean;
        status: number;
        ms: number;
        endpoint_url: string;
        reply?: string;
        raw_json?: any;
        error?: string;
        usage?: {
            input: number;
            output: number;
            cached?: number;
        };
        gen_tps?: number;
        consume_tps?: number;
    } | null;
    applied: any;
    session_id: string | null;
}>;
