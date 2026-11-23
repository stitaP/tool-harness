export interface CaptureShot {
    page: string;
    url: string;
    title: string;
    desktop?: string;
    phone?: string;
    video?: string;
    error?: string;
}
export interface CaptureResult {
    origin: string;
    dir: string;
    shots: CaptureShot[];
    index: string;
}
export interface CaptureOptions {
    out: string;
    maxPages?: number;
    video?: boolean;
    phone?: boolean;
    progress?: (m: string) => void;
    timeoutMs?: number;
}
/** The file a request path maps to in a built site: /about → about.html or about/index.html (static exports use both). */
export declare function siteFile(root: string, urlPath: string): string | undefined;
export declare function serveFolder(root: string): Promise<{
    origin: string;
    close: () => Promise<void>;
}>;
/** Page paths from a sitemap.xml text (the host in it may be the future public one; only the path is kept). */
export declare function sitemapPaths(xml: string): string[];
/** A file-name-safe name for a page path: "/" → home, "/crafts/clay" → crafts-clay. */
export declare function pageName(path: string): string;
export declare function captureSite(target: string, o: CaptureOptions): Promise<CaptureResult>;
/** Files a capture folder holds (for listing after a run). */
export declare function captureFiles(dir: string): string[];
