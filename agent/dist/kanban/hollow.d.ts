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
/**
 * Test files that pass without testing anything: marked as placeholders (TODO_OWNER / "placeholder"), or whose every
 * test only asserts that a variable is set (`assert.ok(srv)`). DineFlow US0452's journey test did both and was accepted.
 */
export declare function placeholderTestsJs(src: string): string[];
/**
 * Route registrations whose handler takes nothing and answers a fixed literal, e.g.
 * `add('GET', '/api/me', () => ({ ok: true, role: 'cashier' }))`. A card told "no screen may hit 404" mounted ~40 of these
 * ahead of the real routes (DineFlow US0455, 2026-11-29): the 404 check passed, real routes were shadowed and earlier
 * journeys broke. Returns the "METHOD /path" of each stub found in `src`.
 */
export declare function stubRoutes(src: string): string[];
