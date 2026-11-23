export declare function keywords(text: string): string[];
/**
 * The spec lines that best match a card's own words, in spec order (at most `max`). Rarer words count more, so
 * "fssai" or "jaggery" pick their lines while words used everywhere do not. Link lists and headings are skipped.
 */
export declare function specFacts(spec: string, cardText: string, max?: number): {
    line: number;
    text: string;
}[];
/** The card's own words: title, user story, what, owner inputs, test cases, acceptance and file names (not the epic, rules or spec path). */
export declare function cardWords(c: {
    title: string;
    body?: string;
    acceptance?: string[];
    files?: string[];
}): string;
/** Files git tracks in the project (falls back to nothing outside a repo). */
export declare function tracked(cwd: string): string[];
/** Names a code file exports (TS/JS exports, Python top-level defs and constants). */
export declare function exportsOf(src: string, ext: string): string[];
/** Already-built project files (not tests) that match the card's words: reuse them instead of writing new copies. */
export declare function reuseFiles(cwd: string, cardText: string, max?: number): {
    path: string;
    exports: string[];
}[];
/** One line on what the project is made of, so a card naming another stack does not silently add one. */
export declare function projectShape(cwd: string): string;
/** The prompt block, or "" when there is nothing useful to add. */
export declare function factsBlock(cwd: string, specRel: string | undefined, cardText: string, o?: {
    shape?: boolean;
}): string;
