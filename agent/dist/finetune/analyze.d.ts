/**
 * Fine-tuning analysis (pure code, no model, no I/O): what the evaluation says about WHY a round worked or failed,
 * what to change next, and the lessons to carry into the next dataset.
 */
export interface Hyper {
    rank: number;
    alpha: number;
    lr: number;
    epochs: number;
    batch: number;
    layers: number;
    maxLen: number;
}
export interface EvalItem {
    id: string;
    kind: "valid" | "probe" | "open";
    question: string;
    reference: string;
    answer: string;
    score: number;
    judged: boolean;
    recall: number | null;
    loop: boolean;
    truncated: boolean;
    type: string;
    page: number;
    topic: string;
    unit: string;
    refChars: number;
    keyFacts: number;
    paraphrases: number;
    reason?: string;
    changed?: boolean;
}
export interface Bucket {
    name: string;
    n: number;
    pass: number;
    passRate: number;
    meanScore: number;
}
export interface Factor {
    factor: string;
    buckets: Bucket[];
    spread: number;
    finding?: string;
}
export interface RoundStats {
    n: number;
    pass: number;
    passRate: number;
    meanScore: number;
    loops: number;
    truncated: number;
    valid: {
        n: number;
        passRate: number;
        meanScore: number;
    };
    probe: {
        n: number;
        passRate: number;
        meanScore: number;
    };
    /** the same held-out facts asked WITH the guide excerpts in the prompt (reading skill); absent when the dataset has no grounded rows */
    open?: {
        n: number;
        passRate: number;
        meanScore: number;
    };
    /** held-out questions from sections that changed in the latest manual update; absent when nothing changed */
    changed?: {
        n: number;
        passRate: number;
    };
}
export interface Lessons {
    updated: string;
    history: {
        round: number;
        hyper: Hyper;
        trainPairs: number;
        validPass: number;
        probePass: number;
        loss?: number;
        note?: string;
    }[];
    factors: Factor[];
    findings: string[];
    recommendations: {
        paraphrasesPerFact?: number;
        maxAnswerChars?: number;
        weakTypes?: string[];
        hyper?: Partial<Hyper>;
        notes: string[];
    };
}
export declare const PASS_SCORE = 70;
/** Facts a good answer must contain: numbers, identifiers (wlserver.exe, AS_CERT_SUBJECT), Title Case names, join symbols, file names. */
export declare function keyFacts(ref: string): string[];
export declare function recallOf(answer: string, ref: string): number | null;
export declare function looping(a: string): boolean;
export declare function summarize(all: EvalItem[], passScore?: number): RoundStats;
export declare function factorTable(items: EvalItem[], passScore?: number): Factor[];
/** What the evidence says to do the next time a dataset is made. */
export declare function recommend(factors: Factor[], stats: RoundStats): Lessons["recommendations"];
export declare function decideNext(h: Hyper, stats: RoundStats, history: Lessons["history"]): {
    hyper: Hyper;
    actions: string[];
    augment: boolean;
};
export declare function buildLessons(prev: Lessons | null, round: {
    round: number;
    hyper: Hyper;
    trainPairs: number;
    stats: RoundStats;
    loss?: number;
    note?: string;
}, items: EvalItem[]): Lessons;
export declare function lessonsMarkdown(l: Lessons, title: string): string;
/** Text added to the dataset writer's prompt when lessons exist. */
export declare function lessonsPromptText(l: Lessons | null | undefined): string;
