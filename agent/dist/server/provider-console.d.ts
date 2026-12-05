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
export declare function providerPresets(): ({
    id: string;
    provider_kind: string;
    label: string;
    base_url: string;
    endpoint_url: string;
    model: string;
    api_key_env: string;
    extra_body: {
        reasoning_effort: string;
    };
    snippet: string;
    raw_payload?: undefined;
} | {
    id: string;
    provider_kind: string;
    label: string;
    base_url: string;
    endpoint_url: string;
    model: string;
    api_key_env: string;
    snippet: string;
    extra_body?: undefined;
    raw_payload?: undefined;
} | {
    id: string;
    provider_kind: string;
    label: string;
    base_url: string;
    endpoint_url: string;
    model: string;
    api_key_env: string;
    raw_payload: {
        model: string;
        state: string;
        questions: {
            is_urgent: {
                type: string;
                instructions: string;
                criteria: {
                    true: string;
                    false: string;
                };
            };
            department: {
                type: string;
                instructions: string;
                criteria: {
                    billing: string;
                    technical: string;
                    sales: string;
                };
            };
            frustration: {
                type: string;
                instructions: string;
                criteria: string[];
            };
        };
    };
    snippet: string;
    extra_body?: undefined;
})[];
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
