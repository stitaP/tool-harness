/**
 * AI services a user can connect with one key (API Console → "Connect an AI service").
 * Every "free" line below was read on the service's own page on CHECKED, not on a third-party list: those were wrong about
 * Mistral, Cerebras, SambaNova, Hugging Face and GitHub Models. `node scripts/check-providers.mjs` reads the pages again.
 */
import type { Runtime } from "../runtime/runtime.js";
export declare const CHECKED = "2026-12-26";
export interface ProviderInfo {
    id: string;
    name: string;
    env: string;
    base_url: string;
    key_url: string;
    key_prefix?: string;
    plan: "free" | "trial" | "paid";
    /** What the free plan allows, in one line. */
    limit: string;
    note?: string;
    model: string;
    context_window: number;
    /** The base URL holds an account id the user must give. */
    needs_account?: boolean;
    /** Accepts calls from a web page, so it also works in the StackBlitz playground. */
    browser: boolean;
    /** The official page behind `limit`, and words that must still be on it. */
    source: string;
    proof: string;
}
export declare const PROVIDERS: ProviderInfo[];
export declare function listProviders(rt: Runtime): {
    checked: string;
    providers: {
        source: string;
        has_key: boolean;
        has_account: boolean | undefined;
        id: string;
        name: string;
        env: string;
        base_url: string;
        key_url: string;
        key_prefix?: string;
        plan: "free" | "trial" | "paid";
        /** What the free plan allows, in one line. */
        limit: string;
        note?: string;
        model: string;
        context_window: number;
        /** The base URL holds an account id the user must give. */
        needs_account?: boolean;
        /** Accepts calls from a web page, so it also works in the StackBlitz playground. */
        browser: boolean;
    }[];
};
/** The service's own list, read now, so a model that was withdrawn is not offered. Free models only, where the service marks them. */
export declare function listProviderModels(rt: Runtime, id: string): Promise<{
    models: string[];
    live: boolean;
    free_only: boolean;
}>;
/** What went wrong, in words that say what to do next. */
export declare function explainFailure(p: ProviderInfo, status: number, raw: string, model: string): string;
/** Try the key with one short real request and save it only when the service accepts it. */
export declare function connectProvider(rt: Runtime, b: {
    id: string;
    api_key?: string;
    account?: string;
    model?: string;
    use?: "none" | "main" | "agent";
    agent_name?: string;
    strengths?: string[];
}): Promise<{
    ok: false;
    saved: boolean;
    message: string;
    ms?: undefined;
    applied?: undefined;
} | {
    ok: true;
    saved: boolean;
    ms: number;
    applied: any;
    message: string;
}>;
/** A pasted sample for Groq, Gemini … uses that service's saved key, not OPENAI_API_KEY. NVIDIA keeps its key-per-model names. */
export declare function keyNameForUrl(baseUrl: string): string | undefined;
/** Take the user's own key out of their profile. */
export declare function forgetProvider(rt: Runtime, id: string): {
    ok: boolean;
};
