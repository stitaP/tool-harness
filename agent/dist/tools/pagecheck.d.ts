/**
 * page_check: open every HTML page of a static site in headless Chromium and report the ones that are broken:
 * a script error, a missing local file (CSS/JS/image), or an empty page. Tests that load pages in jsdom do not
 * notice a page whose content was wiped; this does. Used by the pipeline after each phase and by the agent.
 */
import { type Server } from "node:http";
import { type Tool } from "./types.js";
export interface PageResult {
    page: string;
    ok: boolean;
    problems: string[];
    textChars: number;
    /** with diagnose: console.error messages (development builds explain hydration problems there) */
    console?: string[];
    /** with diagnose: script errors in full (React's development build puts its server/client diff in the message) */
    errors?: string[];
    /** with diagnose: where the page the server sent first differs from the page in the browser after its scripts ran
     * (after a failed hydration React renders on the client, so this points at the element that did not match) */
    diff?: {
        at: number;
        server: string[];
        browser: string[];
    } | null;
}
export interface CheckOptions {
    minText?: number;
    timeoutMs?: number;
    diagnose?: boolean;
}
export declare const pageCheckAvailable: () => boolean;
/** HTML pages of the site: the folder's own and one level of subfolders (admin/…), not tests/docs/node_modules. */
export declare function sitePages(root: string): string[];
export declare function serve(root: string): Promise<{
    server: Server;
    base: string;
}>;
/** Load each page of a static site folder and judge it. `minText`: fewer visible characters than this means the page
 * rendered empty. */
export declare function checkPages(root: string, pages?: string[], o?: CheckOptions): Promise<PageResult[]>;
/** Load each path under a running site (base like http://127.0.0.1:3002/) and judge it. */
export declare function checkUrls(base: string, pages: string[], o?: CheckOptions): Promise<PageResult[]>;
export declare function formatPages(rs: PageResult[]): string;
export declare const pageCheckTool: Tool;
