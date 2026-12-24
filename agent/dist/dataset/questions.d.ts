export type AskFn = (system: string, user: string) => Promise<string>;
export interface AskSpec {
    id: string;
    text: string;
    must?: string[];
    mustNot?: string[];
    label?: string;
}
export interface Wording {
    id: string;
    question: string;
    label?: string;
}
export interface WriteOpts {
    per: number;
    note?: string;
    noteTest?: RegExp;
    min?: number;
    rounds?: number;
    banned?: RegExp;
    maxChars?: number;
    maxCopied?: number;
    rules?: string;
    log?: (s: string) => void;
}
/** Typographic quotes, dashes and spaces to plain ones, so checks and training text agree. */
export declare function plainText(s: string): string;
/** Is a required term there? Numbers may be written 27,000 or "three"; plain words may be singular or plural. */
export declare function hasTerm(question: string, term: string): boolean;
/** Read {"id": ["...", ...]} replies, also when they are cut off, have stray quotes, or group the lists one level deeper. */
export declare function keyedLists(text: string, ids: string[]): Record<string, string[]>;
/** Longest run of words taken over from the description, not counting required terms (those must be copied). */
export declare function copiedRun(question: string, description: string, must?: string[]): number;
/** Sentences and openings that come back in many questions of one batch: keep only the first few of each. */
export declare function capRepeats(list: Wording[], maxSame?: number): {
    keep: Wording[];
    drop: Wording[];
};
export declare function writePrompt(specs: AskSpec[], o: WriteOpts, feedback?: string[], have?: Wording[]): {
    system: string;
    user: string;
};
/** Keep the usable wordings of one reply; count why the others were dropped. */
export declare function sortReply(text: string, specs: AskSpec[], o: WriteOpts, have?: Wording[]): {
    keep: Wording[];
    why: Record<string, number>;
};
/** Write wordings for all specs. Never throws a usable wording away; re-asks only for specs that are short; splits after a failure. */
export declare function writeQuestions(ask: AskFn, specs: AskSpec[], o: WriteOpts): Promise<{
    keep: Wording[];
    short: string[];
    why: Record<string, number>;
    calls: number;
}>;
/** A second agent names the meaning of each wording without seeing the intended label; only agreeing ones are kept. */
export declare function blindCheck(checkers: AskFn[], labels: Record<string, string>, items: Wording[], tries?: number, log?: (s: string) => void): Promise<{
    keep: Wording[];
    drop: (Wording & {
        said?: string;
    })[];
    checker: number;
}>;
/**
 * Share one agent between many callers without drowning it: a timeout or an overload error halves the number of calls
 * in flight, a run of good calls raises it by one again. Works for any provider; no model-specific limits.
 */
export declare function paced(ask: AskFn, max?: number, log?: (s: string) => void): AskFn & {
    limit(): number;
};
/** What a reworded question must keep: numbers, quoted text, switches, file names, and names written like code or in capitals. */
export declare function requiredTerms(question: string): string[];
/** Reword existing questions with all the rules above; ids are positions in the list. */
export declare function reword(ask: AskFn, questions: string[], per: number, log?: (s: string) => void): Promise<{
    i: number;
    variants: string[];
}[]>;
export interface RebuildItem {
    id: string;
    question: string;
    data?: string;
    expect: Record<string, string | string[]>;
    hints?: Record<string, string>;
}
/**
 * The strongest check: a second agent works out every detail of the answer from the question alone (plus the data shown with it).
 * A question that leaves a detail out, or says another one, cannot be rebuilt and is dropped. An expected list means: a free answer that must contain all of them.
 */
export declare function rebuildCheck(checkers: AskFn[], items: RebuildItem[], tries?: number, log?: (s: string) => void): Promise<{
    keep: RebuildItem[];
    drop: (RebuildItem & {
        wrong: string[];
    })[];
    checker: number;
}>;
