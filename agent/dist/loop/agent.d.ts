import type { Runtime } from "../runtime/runtime.js";
export interface TurnOptions {
    sessionId: string;
    userText: string | null;
    images?: string[];
    signal: AbortSignal;
    depth?: number;
    allowedTools?: Set<string>;
    budget?: {
        remaining: number;
    };
    maxIterations?: number;
    headlessApproval?: string;
    takeSteer?: () => string | null;
    clarify?: (q: string, choices?: string[]) => Promise<string | null>;
    userMeta?: Record<string, any>;
    noTools?: boolean;
}
export interface TurnResult {
    final: string;
    iterations: number;
    toolCalls: number;
    toolNames: string[];
    interrupted: boolean;
    error?: string;
    usage: {
        input: number;
        output: number;
    };
    budgetExhausted?: boolean;
    /** the final text was already shown earlier in this turn (clients should not render it again) */
    repeatedFinal?: boolean;
}
/**
 * A shell command split into simple commands at && || ; | (outside quotes), each a list of words. A word that was
 * quoted starts with a double quote, so callers can tell a pattern or literal from a path.
 */
export declare function shellCommands(s: string): string[][];
/**
 * Folder-wide searches outside the project (grep -r ~/Documents, find /Users/…): the folders a terminal command searches
 * recursively that lie outside root. Unattended workers searching the whole disk waste hours and slow the model's own reads.
 */
export declare function outsideSearches(command: string, root: string, cwd?: string): string[];
/**
 * The existing files a tool call searches or reads (grep/cat/sed/find… in a terminal command, read_file, search_files),
 * or, for write_file/patch, the file it writes. Running a script (python3 x.py, node x.js) is neither.
 */
export declare function searchedFiles(c: {
    name: string;
    arguments: string;
}, cwd: string): {
    searched: string[];
    written?: string[];
};
/**
 * Does a tool call read or search the spec file — directly (cat/sed/grep/read_file on it) or with a recursive search over
 * a folder that holds it (grep -rn … . from the project root)?
 */
export declare function specTouched(c: {
    name: string;
    arguments: string;
}, cwd: string, specFile: string): boolean;
/** The tools left when the write-nudge escalates and reading is switched off. */
export declare const WRITE_TOOLS: Set<string>;
/**
 * max_tokens for one model call: whatever the context window has left after the prompt (minus a 5% margin for
 * estimate error), capped by `model.max_output_tokens` when it is > 0 (0 = auto, limited only by the context) and by
 * the provider's own output ceiling. Never below 512, so a nearly full window still gets a usable reply.
 */
export declare function outputBudget(contextWindow: number, promptTokens: number, cap: number, ceiling?: number): number;
export declare function runTurn(rt: Runtime, o: TurnOptions): Promise<TurnResult>;
/** Make the stored history valid again after an interruption or crash. */
export declare function repairDangling(rt: Runtime, sid: string, closing: string): void;
