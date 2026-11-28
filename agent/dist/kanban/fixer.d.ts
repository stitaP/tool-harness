import type { Runtime } from "../runtime/runtime.js";
export interface Problem {
    kind: "test" | "syntax" | "import" | "page" | "script" | "gap";
    files: string[];
    title: string;
    detail: string;
}
export declare function walk(dir: string, root?: string, out?: string[]): string[];
/** The relative imports a JavaScript file names. */
export declare function importsOf(src: string): string[];
/** Local files a page links to (stylesheets, scripts, images), not URLs. */
export declare function pageRefs(html: string): string[];
/** Sections of gap/TODO/fix documents, with the files each one names. */
export declare function gapSections(md: string, known: Set<string>): {
    title: string;
    detail: string;
    files: string[];
}[];
export declare function findProblems(dir: string, log?: (l: string) => void): Promise<Problem[]>;
/**
 * Problems → cards whose file sets never overlap: problems that share a file are merged (union-find), so two agents can
 * never edit the same file at the same time. Problems that name no file each stay a card of their own.
 */
export declare function groupProblems(ps: Problem[]): Problem[][];
/** Project rules to put on every card: the project's own context doc or README, short. */
export declare function projectRules(dir: string): string;
export interface FixPlan {
    board: string;
    cards: {
        key: string;
        title: string;
        files: string[];
    }[];
    problems: number;
}
/** The cards a fix board would get (title and files), without creating anything: what --dry-run prints. */
export declare function previewFix(problems: Problem[]): {
    title: string;
    files: string[];
}[];
/** Create the fix board for a project: one card per group of problems, ready to run. */
export declare function planFixBoard(rt: Runtime, dir: string, problems: Problem[]): FixPlan;
