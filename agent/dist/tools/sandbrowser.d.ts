import type { Runtime } from "../runtime/runtime.js";
export interface SandHit {
    title: string;
    url: string;
    snippet: string;
}
export declare function closeSandBrowser(): Promise<void>;
/** Open url in a fresh sandboxed context, run fn on the page, close the context. */
export declare function withSandPage<T>(rt: Runtime, url: string, fn: (page: any) => Promise<T>, timeoutMs?: number): Promise<T>;
/** Bing's results page, read in the sandboxed browser (DuckDuckGo answers a headless browser with an error page, measured;
 * it is tried second). Bing's redirect links (bing.com/ck/a?…&u=a1<base64url>) are decoded to the real URL. */
export declare function browserSearch(rt: Runtime, q: string, n: number): Promise<SandHit[]>;
/** bing.com/ck/a?…&u=a1<base64url> → the target URL (other URLs unchanged). */
export declare function unBing(url: string): string;
/** A page's readable text as rendered in the sandboxed browser (main/article first, else the body). */
export declare function browserExtract(rt: Runtime, url: string, maxChars: number): Promise<string>;
