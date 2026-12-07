import { type Tool, type ToolContext } from "./types.js";
/** A leading "/" dropped from an absolute path ("Users/me/proj/x.js") would create a nested copy of the whole path inside the project. */
export declare function badPathError(raw: string, abs: string): string | null;
/** A test that cannot fail is not a test: the story would be marked done on nothing. */
export declare function vacuousTestError(rel: string, text: string): string | null;
/** While the kanban board has open stories, the chat does not build the project by hand: the workers do, with tests and commits. */
export declare function boardOwnsError(ctx: ToolContext, abs: string): string | null;
/** A kanban worker builds what the spec says; it never rewrites the spec to match what it built. */
export declare function specOwnsError(ctx: ToolContext, abs: string): string | null;
/** "[REDACTED]" is how hidden secrets are displayed, never real code: writing it back corrupts the file. */
export declare function placeholderError(before: string, after: string): string | null;
/** Numbered outline of a large file: its declarations, routes, tests and headings (what a model needs to pick a range). */
export declare function fileOutline(rel: string, lines: string[], n: number): string;
/** Overwriting most of an existing file is how earlier work gets lost (a page replaced by an empty shell). */
export declare function shrinkError(before: string, after: string, rel: string, canForce: boolean): string | null;
export declare const readFileTool: Tool;
export declare const writeFileTool: Tool;
/**
 * An edit that turns a JS/TS file that parsed into one that does not is refused (nothing is written). DineFlow 2026-12-06:
 * nemotron added a second `import { registerRiderRoutes }` to src/server/routes/index.ts twice; the project has no tsc, so
 * the edit got no feedback, the server stopped starting, and every card on the shared checkout failed for hours.
 * agent.refuse_parse_errors: false turns this off.
 */
export declare function breaksParse(before: string, after: string, abs: string, ctx: any): string | null;
/** Exact replace; otherwise whitespace-insensitive line-block match. */
export declare function applyEdit(text: string, oldS: string, newS: string, replaceAll: boolean): {
    text: string;
    count: number;
    fuzzy: boolean;
};
/** Where old_string most likely was meant to match: the file's lines nearest to it, numbered, to copy from. */
export declare function closestBlock(text: string, oldS: string): string;
export declare const patchTool: Tool;
export declare const searchFilesTool: Tool;
export declare const listDirTool: Tool;
