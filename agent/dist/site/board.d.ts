import type { Runtime } from "../runtime/runtime.js";
export declare const SITE_TOOLS: string[];
export interface SiteBoardOptions {
    spec: string;
    project: string;
    board?: string;
    facts?: string;
}
export interface SiteBoardResult {
    board: string;
    cards: string[];
}
/** What the spec says about one page: the line of its "Pages" list that names the file (or nothing). */
export declare function pageLine(spec: string, file: string): string;
export declare function createSiteBoard(rt: Runtime, o: SiteBoardOptions): SiteBoardResult;
