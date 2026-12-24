import type { ConfigStore } from "../config.js";
import type { Provider } from "../providers/types.js";
export interface Page {
    n: number;
    text: string;
}
export interface Unit {
    id: string;
    pages: number[];
    title: string;
    text: string;
}
export interface Pair {
    question: string;
    answer: string;
    type: string;
    topic: string;
}
export interface VerifiedPair extends Pair {
    unit: string;
    pages: number[];
    by: string;
    checkedBy: string;
    verdict: "pass" | "fix";
    score: number;
    skill: string;
}
export declare function splitPages(md: string): Page[];
export declare function cleanPage(text: string): string;
/** Cover, licence, table-of-contents and near-empty pages teach nothing. */
export declare function isUseful(clean: string): boolean;
export declare function makeUnits(pages: Page[], opts?: {
    min?: number;
    max?: number;
    from?: number;
    to?: number;
    prefix?: string;
}): Unit[];
export declare const QUESTION_TYPES: readonly ["list", "explain", "howto", "fact", "compare", "troubleshoot", "yesno", "short"];
export declare const ANGLES: string[];
/** Extra pass: the product's own vocabulary. Teaches what every named thing is called and means, in the manual's exact words. */
export declare const VOCAB_ANGLE: string;
export declare function genPrompt(unit: Unit, angle: string, count: number, docName: string, extra?: string): {
    system: string;
    user: string;
};
/** Extra, differently worded pairs for facts a trained model got wrong. Never copies the questions it must not see. */
export declare function augmentPrompt(unit: Unit, targets: {
    topic: string;
    question: string;
    answer: string;
}[], perTopic: number, avoid: string[], docName: string): {
    system: string;
    user: string;
};
export declare function verifyPrompt(unit: Unit, pairs: Pair[]): {
    system: string;
    user: string;
};
export declare function stripThink(t: string): string;
export declare function parseJson(text: string): any;
/** The reply was readable but not good enough; the task goes to the next agent and this one is not blamed for a failure. */
export declare class AskNext extends Error {
}
/**
 * Read a {"results":[{"i":0,...}]} reply for n items. An incomplete reply, and a checker that turns down every single item,
 * are not taken at face value: the next agent is asked first. After two such tries the answer is accepted as it is.
 */
export declare function readResults(text: string, n: number, key: string, rejected?: (x: any) => boolean): any[];
export declare function parsePairs(text: string): Pair[];
export declare function badPair(p: Pair): string | null;
export declare function similar(a: string, b: string): number;
/** Drop pairs whose question is a near-copy of one already kept (same unit), or whose answer is identical. */
export declare function dedupe<T extends {
    question: string;
    answer: string;
}>(pairs: T[], threshold?: number): T[];
export declare function targetPairs(chars: number): number;
export declare function classifySkill(text: string): string;
export declare const SYSTEM_PROMPT = "You are a Circana AnalyticServer v18.1 documentation and engineering assistant. Answer accurately with complete steps, parameters, and syntax.";
export interface SftRow {
    id: string;
    confirmed: true;
    skill: string;
    question_type: string;
    guide_name: string;
    page_ref: string;
    source: string;
    topic: string;
    messages: {
        role: string;
        content: string;
    }[];
}
export declare function toSft(v: VerifiedPair, guide: string, noSystemRatio: number): SftRow;
/**
 * Held-out paraphrases: from every topic that has 3+ pairs in a unit, hold out one (by hash) so the model is tested on a
 * differently worded question about a fact it did train on. Closed-book recall under rephrasing is what we measure.
 */
export declare function splitTrainValid(rows: VerifiedPair[], holdoutEvery?: number): {
    train: VerifiedPair[];
    valid: VerifiedPair[];
};
export declare const unitHash: (u: Unit) => string;
export interface Manifest {
    version: 1;
    guide: string;
    docName: string;
    createdAt: string;
    from?: number;
    prefix: string;
    units: Record<string, {
        hash: string;
        pages: number[];
        chars: number;
    }>;
}
export declare function buildManifest(units: Unit[], guide: string, docName: string, from?: number): Manifest;
export declare const readManifest: (dir: string) => Manifest | null;
export declare function readUnits(dir: string): Unit[] | null;
export declare const writeUnits: (dir: string, units: Unit[]) => void;
/** Rows already held out stay held out; `eligible` rows (new questions in new or revised sections) get a fresh held-out split. */
export declare function splitKeepingValid(rows: VerifiedPair[], keepValid: Set<string>, eligible: (r: VerifiedPair) => boolean): {
    train: VerifiedPair[];
    valid: VerifiedPair[];
};
export interface WriteOpts {
    guideName: string;
    docName: string;
    noSystemRatio: number;
    grounded?: number;
    abstain?: number;
    groundChars?: number;
    from?: number;
}
/** Writes qa_verified.jsonl, sft_train/valid(.jsonl), sft_valid_grounded.jsonl, manifest.json and units.jsonl. */
export declare function writeDataset(out: string, units: Unit[], accepted: VerifiedPair[], split: {
    train: VerifiedPair[];
    valid: VerifiedPair[];
}, o: WriteOpts): {
    grounded: number;
    groundedValid: number;
};
/** The verdict of a checker on one written pair → an accepted pair, or the reason it was dropped. */
export declare function acceptPair(p: Pair, r: any | undefined, minScore: number, fixMinScore?: number): {
    pair?: Pair;
    verdict?: "pass" | "fix";
    score?: number;
    why?: string;
};
export interface QaOpts {
    doc: string;
    outDir: string;
    guideName: string;
    docName: string;
    agents?: string[];
    passes?: number;
    parallelPerAgent?: number;
    from?: number;
    to?: number;
    units?: number;
    noSystemRatio?: number;
    minScore?: number;
    lessons?: string;
    dryRun?: boolean;
    log?: (s: string) => void;
    /** add the "domain vocabulary" pass: what is each menu, option, parameter, file and feature called, and what does it mean */
    vocab?: boolean;
    /** share of pairs that also get a passage-grounded copy (0 = none); abstain = share of those that teach "not covered" */
    grounded?: number;
    abstain?: number;
    groundChars?: number;
}
export interface Agent {
    name: string;
    prov: Provider;
    maxOut: number;
    fails: number;
    benched: boolean;
    calls: number;
    ms: number;
}
export interface Task {
    key: string;
    kind: "gen" | "verify";
    allowed: string[];
    run: (a: Agent) => Promise<void>;
}
export declare function buildAgents(cfg: ConfigStore, wanted: string[] | undefined, log: (s: string) => void): Agent[];
export declare function runQaDataset(cfg: ConfigStore, o: QaOpts): Promise<{
    units: number;
    generated: number;
    verified: number;
    rejected: number;
    train: number;
    valid: number;
    grounded: number;
    outDir: string;
}>;
/** Each agent runs `per` workers; a task goes to the first agent in its list that is not benched. A failing agent is benched and its tasks move on. */
export declare function runTasks(agents: Agent[], tasks: Task[], per: number, log: (s: string) => void): Promise<void>;
export declare function appendLine(path: string, line: string): void;
