import type { Unit, VerifiedPair, SftRow } from "./qa.js";
export declare const GROUNDED_SYSTEM: string;
export declare const ABSTAIN_ANSWERS: string[];
/** Paragraph-like blocks of a unit: split on blank lines, then on single lines for the manual's step lists. */
export declare function blocks(text: string): string[];
/** The most relevant blocks of a unit for a question (and, for gold excerpts, its answer), in original order, within maxChars. */
export declare function pickExcerpt(unitText: string, query: string, maxChars: number): string;
/** Other units ranked by word overlap with the question: the confusable neighbours a real retriever would also return. */
export declare function distractorUnits(question: string, units: Unit[], excludeIds: Set<string>, k: number): Unit[];
export interface GroundedOpts {
    chars: number;
    distractors: number;
    abstainRatio: number;
    maxRowChars: number;
}
export declare const GROUNDED_DEFAULTS: GroundedOpts;
export declare function formatExcerpts(items: {
    text: string;
    pages: number[];
    title: string;
}[]): string;
export interface GroundedRow extends SftRow {
    mode: "grounded";
    unit: string;
    question: string;
    abstain: boolean;
}
/** In how many sections does each word occur: a word found in a few sections is a specific term, one found everywhere says nothing. */
export declare function documentFrequency(all: Unit[]): Map<string, number>;
export declare function toGrounded(v: VerifiedPair, units: Map<string, Unit>, all: Unit[], o: GroundedOpts, guide: string, dfIn?: Map<string, number>): GroundedRow | null;
/** Grounded rows for a set of verified pairs. `ratio` is the share of pairs that also get a grounded copy. */
export declare function buildGrounded(rows: VerifiedPair[], units: Unit[], ratio: number, o: Partial<GroundedOpts>, guide: string): GroundedRow[];
