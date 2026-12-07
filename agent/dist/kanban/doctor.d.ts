export interface DoctorCard {
    files?: string[];
    test_cmd?: string;
    writes_tests?: boolean;
}
/** Files a model cannot author: downloaded datasets and maps, archives, model weights, databases, binary media. */
export declare function isDownloadedData(f: string): boolean;
/** Card problems with the fix each needs (empty when none are found). */
export declare function cardDoctor(cwd: string, c: DoctorCard, o?: {
    missingPaths?: (cwd: string, cmd: string) => string[];
    hasCommand?: (name: string) => boolean;
}): string[];
/** A failure reduced to what stays the same between attempts (no timings, ids or counts of seconds). */
/**
 * The line of a failing check's output that says what failed: the first error line after node's "failing tests:" (or the
 * last error-looking line), never a stack frame. The last line was "at async Test.processPendingSubtests (...)" for every
 * node:test failure, so two different failures looked the same and DineFlow US0463 was blocked as "the same failure twice"
 * (2026-12-06: a broken server, then a missing #dishes row).
 */
export declare function failureLine(output: string): string;
export declare function failureSignature(detail: string): string;
/** The card's state as the stall watchdog sees it: changes whenever the check result or the missing files change. */
export declare function progressSignature(reason: string): string;
/** The project's own command, or one on PATH. */
export declare function commandExists(cwd: string, name: string, path?: string): boolean;
/**
 * What an npm-script check really runs: `npm test -- cookieNames` with "test": "node --test --test-name-pattern cookieNames"
 * becomes `node --test --test-name-pattern cookieNames cookieNames`. Shown next to a failing check so the model sees the
 * doubled argument instead of re-running the same command. Undefined when the command runs no npm script.
 */
export declare function expandNpmCheck(cwd: string, testCmd: string): string | undefined;
/**
 * A failing check that names absolute paths outside the project, where the same file exists inside it: the test builds
 * its paths from the wrong folder (one `.parent` / `..` too many or too few). Models stare at the assertion instead of the
 * path, so the hint names both and the fix. Undefined when no such path is in the output.
 */
export declare function outsidePathHint(cwd: string, output: string): string | undefined;
