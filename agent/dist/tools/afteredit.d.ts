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
/** The note appended to a write_file / patch result: what formatted the file and what the compiler says about it. */
export declare function afterEdit(abs: string, root: string, o?: {
    format?: boolean;
    diagnostics?: boolean;
}): Promise<string>;
