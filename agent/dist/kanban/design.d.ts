import type { Runtime } from "../runtime/runtime.js";
import type { ChatRequest } from "../providers/types.js";
import { type Hit } from "../tools/web.js";
export interface DesignSource {
    title: string;
    markdown: string;
    origin: string;
    files: string[];
}
export interface Chunk {
    index: number;
    heading: string;
    text: string;
}
export interface ChunkNotes {
    index: number;
    heading: string;
    summary: string;
    goals: string[];
    components: {
        name: string;
        purpose: string;
    }[];
    requirements: string[];
    constraints: string[];
    technologies: string[];
    unknowns: string[];
}
export interface EpicPlan {
    id: string;
    title: string;
    goal: string;
    sections: number[];
}
export interface Overview {
    title: string;
    summary: string;
    stack: string[];
    test_strategy: string;
    epics: EpicPlan[];
}
export interface Question {
    q: string;
    why: string;
    query: string;
}
export interface Finding {
    question: string;
    query: string;
    answer: string;
    facts: string[];
    sources: {
        title: string;
        url: string;
    }[];
    searchedWith: string;
    failed?: string;
    queries?: string[];
    pdfs?: string[];
}
export interface RepoHit {
    full_name: string;
    url: string;
    clone_url: string;
    description: string;
    stars: number;
    license: string;
    size_kb: number;
    pushed_at: string;
    language: string;
    archived?: boolean;
}
export interface PriorArt {
    repo: string;
    url: string;
    license: string;
    stars: number;
    pushed: string;
    language: string;
    path?: string;
    cloned: boolean;
    verdict: "fork" | "library" | "reference" | "skip";
    fit: string;
    covers: string[];
    gaps: string[];
    risks: string[];
    how_to_use: string;
    error?: string;
}
export interface StoryPlan {
    id: string;
    epic: string;
    title: string;
    user_story?: string;
    inputs?: string[];
    what: string;
    why: string;
    depends_on: string[];
    files: string[];
    steps: string[];
    acceptance: string[];
    test_cases: string[];
    check_cmd: string;
    references: string[];
    undo: string;
    size: string;
    flags?: string[];
}
export interface DesignProgress {
    stage: "read" | "outline" | "research" | "prior-art" | "plan" | "check" | "review" | "board" | "done" | "error" | "estimate";
    message: string;
    done?: number;
    total?: number;
    at: number;
}
export interface DesignResult {
    board: {
        id: string;
        name: string;
    };
    epics: number;
    stories: number;
    findings: number;
    dir: string;
    report: string;
    gaps: string[];
    keys: string[];
    priorArt: PriorArt[];
    pdfs: string[];
    fixed: number;
    flagged: number;
}
/** What the pipeline needs from the outside world; tests pass fakes. */
export interface DesignDeps {
    chat: (req: ChatRequest) => Promise<{
        content: string;
        reasoning?: string;
    }>;
    search: (q: string) => Promise<{
        hits: Hit[];
        source: string;
        errors: string[];
    }>;
    /** a page or document as text; PDFs are downloaded into saveDir (when given) and converted */
    extract: (url: string, maxChars: number, saveDir?: string) => Promise<string>;
    contextWindow: number;
    /** does this URL open (status below 400)? used to drop dead references */
    probe?: (url: string) => Promise<boolean>;
    /** GitHub repository search, best first */
    github?: (q: string, n: number) => Promise<RepoHit[]>;
    /** shallow-clone a repository into dest (never runs anything from it) */
    clone?: (cloneUrl: string, dest: string) => Promise<void>;
    /** is this command installed here? (checks a story's check command) */
    which?: (cmd: string) => boolean;
}
export interface DesignOptions {
    source: string;
    project: string;
    board?: string;
    research?: boolean;
    /** look for free GitHub repos that already do this, download and judge them (default: kanban.design.prior_art) */
    priorArt?: boolean;
    maxSearches?: number;
    storiesPerEpic?: number;
    /** start over even when an unfinished run of the same design exists (default: resume it) */
    fresh?: boolean;
    /**
     * lean run for slow models and small builds: research only the questions the design lists (one page each, one round),
     * 2 stories per epic, rule checks without the model's critique and rewrite rounds, no gap review
     */
    lean?: boolean;
    /** resume an unfinished run but write every epic's stories again (outline and research are kept) */
    replan?: boolean;
    /** keep the finished run's own stories (not its gap stories) and redo only the coverage review and the gap stories */
    regap?: boolean;
    signal?: AbortSignal;
    onProgress?: (p: DesignProgress) => void;
}
/** One file as Markdown-ish text. PDF and office files go through the document converter (pdftotext or macOS PDFKit; built-in Word/RTF/ODT readers). */
export declare function fileToText(path: string): Promise<string>;
/** Read a design from a file, a folder (every readable file, in name order) or an http(s) URL. */
export declare function readDesign(src: string, extract?: (url: string, max: number, saveDir?: string) => Promise<string>, cwd?: string, saveDir?: string): Promise<DesignSource>;
/** Split by headings into chunks of at most maxChars, keeping each chunk's heading path; text without headings is split by paragraphs. */
export declare function chunkDesign(md: string, maxChars: number, splitTop?: boolean): Chunk[];
declare function askJson<T = any>(deps: DesignDeps, user: string, maxTokens: number, signal?: AbortSignal, salvage?: (raw: string) => T | undefined): Promise<T>;
export declare function outlineChunk(deps: DesignDeps, title: string, c: Chunk, total: number, signal?: AbortSignal): Promise<ChunkNotes>;
/** The bullet points of a design part (questions left out): the document's own requirement lines. */
export declare function partBullets(text: string): string[];
/** Notes plus every bullet point of their part, so the epics, prior-art judging and the final coverage check see each line the
 * document lists even when the model's notes kept only some (measured: 4 of the owner's 15 requirement lines). */
export declare function withBullets(notes: ChunkNotes[], chunks: Chunk[]): ChunkNotes[];
export declare function makeOverview(deps: DesignDeps, title: string, notes: ChunkNotes[], budget: number, signal?: AbortSignal): Promise<Overview>;
/** The questions a design lists itself (list items under a heading such as "Open questions" or "Research questions"):
 * researched first, word for word, before any the model plans. The search query is the question without its question words. */
export declare function specQuestions(markdown: string, max?: number): Question[];
export declare function planQuestions(deps: DesignDeps, ov: Overview, notes: ChunkNotes[], max: number, signal?: AbortSignal): Promise<Question[]>;
/** Choose which search hits to read: official documentation first, never video or social sites, at most `n`. PDFs are picked separately. */
export declare function pickPages(hits: Hit[], n: number, extraOfficial?: string[]): Hit[];
export declare const isPdfUrl: (u: string) => boolean;
/** PDFs among the hits (papers, specifications, datasheets, manuals), in search order. */
export declare function pickPdfs(hits: Hit[], n: number): Hit[];
export interface ResearchOpts {
    pagesPer: number;
    pdfsPer: number;
    rounds: number;
    budget: number;
    saveDir?: string;
}
/**
 * One question, researched in rounds: search, read the best pages and PDFs, answer from them; when the model says the answer is
 * incomplete it proposes new search words and the next round adds what they find (pages already read are skipped).
 */
export declare function researchQuestion(deps: DesignDeps, ov: Overview, q: Question, o: ResearchOpts | number, signal?: AbortSignal): Promise<Finding>;
/** Links the design itself cites (a "Sources" list, inline links): read first, they are what the author relied on. */
export declare function citedUrls(md: string, max?: number): string[];
export declare function readCited(deps: DesignDeps, ov: Overview, urls: string[], signal?: AbortSignal, saveDir?: string): Promise<Finding[]>;
export declare function researchMarkdown(ov: Overview, fs: Finding[]): string;
/** Licenses that allow use and modification (SPDX ids as GitHub reports them). Copyleft ones are allowed but flagged. */
export declare const FREE_LICENSES: Set<string>;
export declare function repoQueries(deps: DesignDeps, ov: Overview, signal?: AbortSignal): Promise<string[]>;
/** Free-licensed, not archived, not huge; most stars first. */
export declare function pickRepos(hits: RepoHit[], max: number, maxMb: number): RepoHit[];
/** What a reviewer reads first in a repo: README, file tree, manifests, languages. Read only; nothing is executed. */
export declare function repoSnapshot(dir: string, budget?: number): string;
export declare function judgeRepo(deps: DesignDeps, ov: Overview, notes: ChunkNotes[], r: RepoHit, snapshot: string, signal?: AbortSignal): Promise<Omit<PriorArt, "repo" | "url" | "license" | "stars" | "pushed" | "language" | "cloned" | "path">>;
export declare function findPriorArt(deps: DesignDeps, ov: Overview, notes: ChunkNotes[], dir: string, o: {
    max: number;
    maxMb: number;
}, say: (m: string, d?: number, t?: number) => void, signal?: AbortSignal): Promise<PriorArt[]>;
export declare function priorArtMarkdown(ov: Overview, arts: PriorArt[], project: string): string;
export declare function planEpic(deps: DesignDeps, ov: Overview, epic: EpicPlan, chunks: Chunk[], notes: ChunkNotes[], fs: Finding[], prior: StoryPlan[], budget: number, perEpic: number, signal?: AbortSignal, art?: string, own?: string): Promise<StoryPlan[]>;
/** Unique ids, dependencies that exist and point backwards (no cycles), at least one acceptance item. Returns the stories in a valid order. */
export declare function normalizePlan(stories: StoryPlan[]): StoryPlan[];
/** Rule checks a person would make when reading a story; each problem is one short sentence. */
export declare function checkStory(s: StoryPlan, which?: (cmd: string) => boolean): string[];
/** The model's own review of one epic's stories: independent, valuable, small, testable, true to the spec. */
export declare function critiqueStories(deps: DesignDeps, ov: Overview, epic: EpicPlan, stories: StoryPlan[], signal?: AbortSignal): Promise<Map<string, string[]>>;
/** Rewrite the stories that have problems (ids and epics stay); returns the rewritten ones. */
export declare function fixStories(deps: DesignDeps, ov: Overview, epic: EpicPlan, bad: {
    story: StoryPlan;
    problems: string[];
}[], fs: Finding[], budget: number, signal?: AbortSignal): Promise<StoryPlan[]>;
export declare function fillGaps(deps: DesignDeps, ov: Overview, gaps: string[], stories: StoryPlan[], fs: Finding[], budget: number, signal?: AbortSignal): Promise<StoryPlan[]>;
/** A "story" about the plan itself (reorder, resequence stories), not something to build. */
export declare function metaStory(title: string): boolean;
/** Two titles that name the same work (word overlap of 60 % or more, plural and verb words ignored). */
export declare function sameStory(a: string, b: string): boolean;
/** The epic a gap story belongs to. Measured with Flint 40B: the model put all 21 gap stories in E2, among them vendor bidding,
 * payments and fleet tracking. The model's choice stands unless another epic (its title, goal and stories) shares clearly more
 * words with the story; a story with no valid epic goes to the epic it shares most words with. */
export declare function gapEpic(text: string, chosen: string | undefined, ov: Overview, stories: StoryPlan[]): string;
/** Keep the stories grouped by epic in epic order (gap stories land at the end of their epic), then re-check dependencies. */
export declare function orderByEpic(stories: StoryPlan[], ov: Overview): StoryPlan[];
/** A reply cut off inside a list of strings ({"gaps": ["a", "b", "c…): keep the complete strings (measured: the coverage review was
 * dropped whole because its long list was cut at the token cap, and the report then said "none"). */
export declare function salvageList(key: string): (raw: string) => any;
/** The coverage review. Uncovered requirements (gaps) become new stories; duplicates, contradictions and ordering mistakes
 * (problems) only go to the report: measured (DineFlow, Flint 40B) mixing them made "Fix payment story ordering" cards. */
export declare function reviewPlan(deps: DesignDeps, ov: Overview, notes: ChunkNotes[], stories: StoryPlan[], budget: number, signal?: AbortSignal): Promise<{
    gaps: string[];
    problems: string[];
}>;
/** A design line "Who: Some app (device) — what they do" (a table row) names an app; true when no story title names that app
 * (one of its words plus app/board/screen …). */
export declare function missingScreen(req: string, stories: StoryPlan[]): boolean;
/** A review reply cut off inside "covered": keep the complete "R7": "E2-S3" pairs. */
export declare function salvageCovered(raw: string): any;
export declare function storyBody(s: StoryPlan, ov: Overview, epic: EpicPlan, specRel: string, fs: Finding[]): string;
export declare function defaultDeps(rt: Runtime): DesignDeps;
/** The newest run folder of this design that did not finish (no report.md) and was made from the same text: it is resumed.
 * finishedToo also accepts finished runs (--replan); markdown undefined accepts any text (--replan after the design changed). */
export declare function unfinishedRun(root: string, name: string, markdown: string | undefined, finishedToo?: boolean): string | undefined;
/** Tested modules from the owner's earlier projects (shared capability index, example projects) that match this text. */
export declare function ownReuse(rt: Runtime, project: string, text: string, title: string, max?: number): Promise<string>;
export declare function designToBoard(rt: Runtime, o: DesignOptions, depsIn?: DesignDeps): Promise<DesignResult>;
export interface DesignJob {
    id: string;
    source: string;
    project: string;
    status: "running" | "done" | "error" | "stopped";
    started: number;
    finished?: number;
    log: DesignProgress[];
    result?: DesignResult;
    error?: string;
}
export declare function startDesignJob(rt: Runtime, o: Omit<DesignOptions, "signal" | "onProgress">, deps?: DesignDeps): DesignJob;
export declare function designJob(rt: Runtime, id?: string): DesignJob | null;
/** The design run that is going right now, if any. */
export declare function runningDesignJob(): DesignJob | null;
/** What a chat model is told while a design run is going: stop and let it finish. */
export declare const DESIGN_WAIT = "Do NOT wait for it, poll it, sleep, make another board, create tickets, read the documents yourself or write any code: the run builds the whole board on its own and takes from several minutes to an hour. End your turn now: tell the user the run has started, that they can follow it in Kanban (board menu \u203A New board from a design document) or ask you for its status, and that the draft board will wait for their review.";
export declare function stopDesignJob(id?: string): boolean;
export declare function describeJob(j: DesignJob | null): string;
export declare const __test: {
    askJson: typeof askJson;
};
export {};
