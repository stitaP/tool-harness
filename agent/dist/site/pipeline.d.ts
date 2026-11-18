import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { type WebHit } from "./research.js";
export interface SiteDeps {
    chat(req: ChatRequest): Promise<ChatResponse>;
    progress?(stage: string, message: string): void;
    /** browser check of the built pages (script errors, missing files, empty pages); omitted = skipped */
    pageCheck?(root: string, pages: string[]): Promise<{
        page: string;
        ok: boolean;
        problems: string[];
    }[]>;
    /** HTTP status of a URL (for --check-links); omitted = fetch with a timeout */
    probe?(url: string): Promise<number>;
    /** web search and page reading for research (--research); omitted = no research */
    search?(query: string, n: number): Promise<WebHit[]>;
    read?(url: string): Promise<string>;
    encyclopedia?(query: string, n: number): Promise<WebHit[]>;
}
export interface SitePipelineOptions {
    /** the design: the specification text (pages, requirements) */
    spec: string;
    /** the facts the pages may use; every source URL in a page must appear in this text */
    facts: string;
    outDir: string;
    maxAttempts?: number;
    maxFixRounds?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    /** write every page again; by default a page whose saved content still passes is kept (a stopped run resumes) */
    fresh?: boolean;
    /** https address the site will live at: canonical links, og:url and sitemap.xml */
    baseUrl?: string;
    /** when the facts were gathered (default: a date on a "checked / gathered / research notes" line of the facts text) */
    factsChecked?: string;
    /** check that every cited source URL still answers (warnings in the report, not failures) */
    checkLinks?: boolean;
    /** commit the site to git in outDir (a repository is created there when outDir has none of its own) */
    commit?: boolean;
    /** pages to write again even if their saved content passes (slugs) */
    redo?: string[];
    /** after the build, look up on the web the names the site mentions without a source, then write again the pages that name them */
    research?: boolean;
    /** research names again even if an earlier run already looked them up */
    researchAgain?: boolean;
    /** what the site is about, added to each search (default: the site name) */
    researchContext?: string;
    /** today's date (YYYY-MM-DD), for the research's "checked" dates */
    today?: string;
}
export interface PageOutcome {
    slug: string;
    file: string;
    ok: boolean;
    attempts: number;
    problems: string[];
}
export interface SitePipelineResult {
    ok: boolean;
    rounds: number;
    calls: number;
    seconds: number;
    pages: PageOutcome[];
    problems: string[];
    reportPath: string;
    warnings: string[];
    commit?: string;
    /** names looked up on the web in this run, and how many facts each gave */
    researched?: {
        topic: string;
        facts: number;
    }[];
}
/** The first JSON object in a model reply (fences and prose around it are ignored). */
export declare function extractJson(text: string): any;
/** Every https URL written in the facts text: the only URLs a page may cite. */
export declare function allowedUrls(facts: string): Set<string>;
/** When the facts were gathered: a YYYY-MM-DD date on a line that says so (checked, gathered, retrieved, accessed, research
 * notes), never just the first date in the file (that is usually a fact's own date). */
export declare function factsDateIn(text: string): string | undefined;
/** Every number (2+ digits) written in a text: the figures and years a page may state. */
export declare function numbersIn(text: string): Set<string>;
/** A figure or year on the page that is in neither the FACTS nor the SPEC was made up (or miscopied: "2010" for "2011"). */
export declare function numberProblems(content: any, allowed: Set<string>): string[];
/** The allowed URL on the same site closest to a miscopied one (measured: Flint wrote Toy_QCO.pdf, then Toy_QCO_order.pdf,
 * for Toy_QC_order.pdf); undefined when nothing is close. */
export declare function nearestUrl(url: string, allowed: Set<string>): string | undefined;
export declare function sourceProblems(content: any, allowed: Set<string>): string[];
/** The schema without the harness's own "x-" keywords (servers turn a schema into a grammar and may reject unknown words). */
export declare function forServer(schema: any): any;
export declare function runSitePipeline(o: SitePipelineOptions, deps: SiteDeps): Promise<SitePipelineResult>;
