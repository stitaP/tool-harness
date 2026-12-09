export declare function expandHome(p: string): string;
export declare function resolvePath(cwd: string, p: string): string;
/**
 * A card working in <root>/.stitap-worktrees/<KEY>: the main checkout's root and the worktree's root, else null.
 * Agents copied the project's absolute path from the prompt and ran `cd <root> && npm install …`, writing into the main
 * checkout instead of their worktree; that made main dirty, so the next card got no worktree (GridSight US0043/US0044,
 * 2026-12-07).
 */
export declare function worktreeRoots(cwd: string): {
    main: string;
    wt: string;
} | null;
/** An absolute path into the main checkout, seen from a worktree card: the same path in the worktree (main's .stitap/ stays). */
export declare function intoWorktree(cwd: string, abs: string): string;
/** The same, for every occurrence of the main checkout's path inside a shell command. */
export declare function commandIntoWorktree(cwd: string, command: string): string;
export declare function blockedReason(abs: string, blocked: string[], write: boolean): string | null;
/**
 * Files the agent's file tools must never change: `security.protected_paths` (absolute or ~ globs) plus the patterns in a
 * `.stitap-protected` file (one glob per line, relative to that file's folder, # comments) found in the target's folder
 * or any parent — e.g. a project marks `tests/**` so provided tests can't be rewritten.
 */
export declare function protectedReason(abs: string, globs?: string[]): string | null;
/** Throws when a URL is not allowed by egress policy. */
export declare function checkEgress(url: string, opts: {
    allowPrivate: boolean;
    allowlist: string[];
}): Promise<URL>;
