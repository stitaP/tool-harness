import type { Card, KanbanBoard } from "./board.js";
import { type Step } from "../tools/webtest.js";
export interface Manifest {
    files: string[];
    exports: Record<string, string[]>;
    pages: string[];
}
export interface CheckLine {
    name: string;
    ok: boolean;
    skipped?: boolean;
    detail: string;
}
export interface VerifyReport {
    key: string;
    ok: boolean;
    checks: CheckLine[];
    evidenceDir: string;
    shots: string[];
    markdown: string;
}
/** Files that exist but hold nothing real: empty, or only comments and whitespace (the placeholders a scaffold leaves). Folders are skipped. */
export declare function stubFiles(cwd: string, files?: string[]): string[];
/** Files, exports and pages a phase spec promises. */
export declare function parseManifest(md: string): Manifest;
export declare function exportsName(src: string, name: string): boolean;
/**
 * A file a card lists exists. A listed pattern counts as present when at
 * least one file matches it (stars and double stars, e.g. public/js/components/STAR.mjs). Before 2026-12-06 a pattern was checked as a literal file name, so a card that listed one
 * could never pass however many matching files the agent wrote (GridSight US00210: blocked after 4 attempts with all
 * six component files written).
 */
export declare function cardFileExists(cwd: string, f: string): boolean;
/** Files under cwd matching a simple glob (*, **, ?, {a,b}); at most `limit`. Skips node_modules, .git, worktrees. */
export declare function globMatches(cwd: string, pattern: string, limit?: number): string[];
/** Files that must exist and exports that must be present. Returns the problems found (empty = built). */
export declare function checkBuilt(cwd: string, files?: string[], exports?: Record<string, string[]>): string[];
/** Files named in a section's heading/opening lines, the exports declared in its code blocks, and (for a "folders" section) the folders it lists. */
export declare function sectionManifest(heading: string, body: string): {
    files: string[];
    exports: Record<string, string[]>;
};
/** Browser steps the tests story wrote for a phase: tests/functional/<phase>.functional.json (a JSON array of webtest steps). */
export declare function loadFunctional(cwd: string, spec?: string): Step[];
export declare function verifyCard(board: KanbanBoard, ref: string, o?: {
    skipRegression?: boolean;
}): Promise<VerifyReport>;
/** A dependency-free node:test file for the static part of a phase: files, exports, pages and their local references. */
export declare function generateVerifyTest(card: Card, manifest: Manifest): string;
/** Write tests/verify/<phase>.verify.test.mjs for a card with a spec. Returns the path. */
export declare function writeVerifyTest(board: KanbanBoard, ref: string): string;
