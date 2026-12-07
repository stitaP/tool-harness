/** Format the file with the first formatter the project has; the formatter's name, or "" when none ran. */
export declare function formatFile(abs: string, root: string): Promise<string>;
export declare function diagnose(abs: string, root: string): Promise<{
    checker: string;
    errors: string[];
} | undefined>;
/**
 * Compiler errors in a set of files (a card's files): one `tsc --noEmit -p <tsconfig>` run per project for the
 * TypeScript ones (errors filtered to those files), the per-file check for the rest. Missing files are skipped.
 */
export declare function compileErrors(files: string[], root: string): Promise<string[]>;
/**
 * The syntax error Node reports for this JavaScript/TypeScript source, or null when it parses (or the language is not JS/TS).
 * TypeScript is type-stripped first (Node's own stripper keeps line numbers). Catches what `node --check file.ts` misses,
 * e.g. "Identifier 'registerRiderRoutes' has already been declared" from a duplicate import. Synchronous, ~50 ms.
 */
export declare function parseError(source: string, file: string): string | null;
/** The note appended to a write_file / patch result: what formatted the file and what the compiler says about it. */
export declare function afterEdit(abs: string, root: string, o?: {
    format?: boolean;
    diagnostics?: boolean;
}): Promise<string>;
