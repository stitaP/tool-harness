/** The script files a test command runs (python3 x.py, node x.mjs, sh x.sh, ./x.py …) that exist under cwd. */
export declare function checkScripts(cwd: string, testCmd: string): string[];
/** Reasons the check a test command runs proves nothing (empty when it looks like a real check). */
export declare function hollowCheck(cwd: string, testCmd: string): string[];
/**
 * The test-name filter a check applies: `--test-name-pattern X` / `-t X` in the command, or the words after `--` of an
 * npm script that ends with such a flag (`"test": "node --test --test-name-pattern"` + `npm test -- checkout`).
 */
export declare function namePattern(cwd: string, testCmd: string): string | undefined;
/** Project-relative test files that have a test whose name matches the filter. */
export declare function testFilesMatching(cwd: string, pat: string): string[];
