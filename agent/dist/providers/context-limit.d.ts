/** Where discovered limits are kept (set once by the runtime to <profile home>/context-limits.json). */
export declare function setContextCacheDir(home: string): void;
/** A limit found earlier for this endpoint and model (0 when none, or older than 7 days). */
export declare function knownContextLimit(baseUrl: string | undefined, model: string): number;
export declare function rememberContextLimit(baseUrl: string | undefined, model: string, limit: number): void;
/** The numbers an over-limit error names: cap = the most max_tokens may be; limit = the model's whole context window. */
export declare function parseLimitError(body: string): {
    cap?: number;
    limit?: number;
};
type Post = (maxTokens: number) => Promise<{
    status: number;
    body: string;
}>;
/** Find the context window with at most two tiny requests (see the file header). 0 when the endpoint does not say. */
export declare function probeContextLimit(post: Post): Promise<number>;
/** Probe an OpenAI-compatible endpoint (and remember the answer). */
export declare function discoverContextLimit(o: {
    baseUrl: string;
    model: string;
    apiKey?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
}): Promise<number>;
export {};
