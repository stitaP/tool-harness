import type { ChatRequest, ChatResponse } from "../providers/types.js";
export interface WebHit {
    title: string;
    url: string;
    snippet: string;
}
export interface ResearchDeps {
    chat(req: ChatRequest): Promise<ChatResponse>;
    search(query: string, n: number): Promise<WebHit[]>;
    /** readable text of a page */
    read(url: string): Promise<string>;
    /** an encyclopedia's own search (Wikipedia), tried when the web search finds too little */
    encyclopedia?(query: string, n: number): Promise<WebHit[]>;
    progress?(stage: string, message: string): void;
}
export interface Finding {
    fact: string;
    quote: string;
    url: string;
    title: string;
}
export interface TopicResearch {
    topic: string;
    query: string;
    checked: string;
    findings: Finding[];
    /** pages looked at and why each gave nothing (or how many facts it gave) */
    tried: {
        url: string;
        title: string;
        note: string;
    }[];
}
export interface ResearchFile {
    context: string;
    topics: Record<string, TopicResearch>;
}
export interface ResearchOptions {
    topics: string[];
    /** what the site is about, added to every search and given to the model ("India handicraft toys") */
    context: string;
    contentDir: string;
    /** today's date, YYYY-MM-DD (when the pages were read) */
    checked: string;
    maxSources?: number;
    maxFacts?: number;
    maxAttempts?: number;
    passageChars?: number;
    maxTokens?: number;
    signal?: AbortSignal;
}
/** lower case, accents removed, every run of non-letters/digits one space: "Kondapalli's  toys!" → "kondapalli s toys" */
export declare function norm(s: string): string;
/** The words of the context worth matching ("India's Handicraft Toys" → handicraft, toy). */
export declare function contextWords(context: string): string[];
/** "India's Handicraft Toys" → "India handicraft toys" (the site name as a search context). */
export declare function contextFromName(name: string): string;
/** Search hits worth reading for a topic, best first: no junk sites, the topic named, encyclopedias and official pages first. */
export declare function rankHits(hits: WebHit[], topic: string, context: string): WebHit[];
/** The hit names the site's subject (a context word) in its title, snippet or address. */
export declare function onSubject(h: WebHit, context: string): boolean;
/** The sentences of a page that name the topic, each with its neighbours, best (most context words) first, then put back in
 * page order, up to maxChars. Windows are separated by " … ". */
export declare function passagesAbout(text: string, topic: string, context: string, maxChars: number): string[];
interface Src {
    n: number;
    url: string;
    title: string;
    passages: string[];
}
/** Why a proposed fact is not kept (empty: kept). */
export declare function findingProblems(f: {
    source: number;
    quote: string;
    fact: string;
}, sources: Src[], topic: string): string[];
export declare function loadResearch(contentDir: string): ResearchFile | undefined;
/** Topics the research found facts for. */
export declare function foundTopics(r: ResearchFile | undefined): string[];
/** research.json → the FACTS text the pages may use (only topics with verified facts). */
export declare function researchMarkdown(r: ResearchFile): string;
export declare function saveResearch(contentDir: string, r: ResearchFile): void;
/** Research each topic; results are merged into content/research.json (a topic researched again is replaced). */
export declare function runResearch(o: ResearchOptions, deps: ResearchDeps): Promise<{
    results: TopicResearch[];
    calls: number;
}>;
export {};
