import type { Runtime } from "../runtime/runtime.js";
export interface QwenTokenizerProfile {
    family: "qwen3-coder" | "qwen3" | "qwen3.5" | "qwen2.5" | "qwen" | "other";
    label: string;
    source: string;
    jinja: boolean;
    special_tokens: string[];
    tool_parser: string;
    thinking_control: boolean;
    template_file?: string;
    tokenizer_json?: string;
    vocab_gguf?: string;
}
export interface LocalModelEntry {
    name: string;
    alias: string;
    path: string;
    size_mb: number;
    family: QwenTokenizerProfile["family"];
    tokenizer: QwenTokenizerProfile;
    recommended: {
        engine: "tokenwing-moe" | "metal";
        kv: "q4_0" | "q8_0";
        ctx: number | "auto";
        ubatch: number;
        batch: number;
        flash_attn: boolean;
        mlock: boolean;
        fit_margin_mb: number;
        threads: number;
        moe_slots?: number;
        gpu_warning?: string;
    };
}
export declare function findTokenwingServer(): string | null;
export declare function findLlamaServer(): string | null;
export declare function findQwenTokenizerAssets(family?: QwenTokenizerProfile["family"]): {
    template_file?: string;
    tokenizer_json?: string;
    tokenizer_config?: string;
    vocab_gguf?: string;
    source?: string;
};
export declare function qwenProfileFor(name: string): QwenTokenizerProfile;
export declare function discoverLocalModels(extraDir?: string): {
    models: LocalModelEntry[];
    wired_limit_mb: number;
    ram_mb: number;
    llama_server: string | null;
    tokenwing_server: string | null;
    qwen_assets: ReturnType<typeof findQwenTokenizerAssets>;
};
/** Estimate or measure exact tokens for text using running llama-server /tokenize or Qwen BPE + ChatML special tokens. */
export declare function tokenizeWithQwen(opts: {
    text: string;
    port?: number;
    modelName?: string;
}): Promise<{
    source: "llama-server";
    profile: QwenTokenizerProfile;
    count: any;
    tokens: any;
} | {
    source: "qwen-bpe-estimate";
    profile: QwenTokenizerProfile;
    count: number;
    tokens: {
        id: number;
        piece: string;
    }[];
}>;
export interface LocalStartOpts {
    model_path: string;
    alias?: string;
    engine?: "tokenwing-moe" | "metal";
    moe_slots?: number;
    port?: number;
    ctx?: number | "auto";
    kv?: "q4_0" | "q8_0" | "f16";
    ubatch?: number;
    batch?: number;
    threads?: number;
    fit_margin_mb?: number;
    flash_attn?: boolean;
    mlock?: boolean;
    jinja?: boolean;
    template_file?: string;
    wire_to_harness?: boolean;
}
export declare class LocalLlmManager {
    private rt;
    private child;
    private logStream;
    private state;
    constructor(rt: Runtime);
    private tailLog;
    status(): Promise<{
        running: boolean;
        ready: boolean;
        managed: boolean;
        starting: boolean;
        engine: "tokenwing-moe" | "metal";
        pid: number | null;
        port: number;
        model_path: any;
        alias: string;
        ctx: number;
        kv: string;
        jinja: boolean;
        flash_attn: boolean;
        template_file: string | null;
        started_at: number | null;
        error: string | null;
        llama_server: string | null;
        tokenwing_server: string | null;
        wired_limit_mb: number;
        ram_mb: number;
        harness_model: {
            name: string;
            base_url: string;
            context_window: number | undefined;
        };
        log_tail: string[];
    }>;
    start(o: LocalStartOpts): Promise<{
        running: boolean;
        ready: boolean;
        managed: boolean;
        starting: boolean;
        engine: "tokenwing-moe" | "metal";
        pid: number | null;
        port: number;
        model_path: any;
        alias: string;
        ctx: number;
        kv: string;
        jinja: boolean;
        flash_attn: boolean;
        template_file: string | null;
        started_at: number | null;
        error: string | null;
        llama_server: string | null;
        tokenwing_server: string | null;
        wired_limit_mb: number;
        ram_mb: number;
        harness_model: {
            name: string;
            base_url: string;
            context_window: number | undefined;
        };
        log_tail: string[];
    }>;
    stop(): Promise<{
        stopped: boolean;
    }>;
    kill(): void;
}
