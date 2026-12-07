export interface ScreenProblem {
    page: string;
    kind: "missing-id" | "bad-import" | "unknown-route";
    detail: string;
}
/** Every route the server code names: '/api/x/:id' strings and /^\/api\/x\/([^/]+)$/ regex literals, as matchers. */
export declare function serverRoutes(cwd: string): RegExp[];
/** The problems of the given pages (HTML files), or of every page under the project's public folders when none are given. */
export declare function screenProblems(cwd: string, pages?: string[]): ScreenProblem[];
/** Pages a card is responsible for: its HTML files, plus pages that load one of its script files. */
export declare function cardPages(cwd: string, files?: string[]): string[];
export declare const formatScreenProblems: (ps: ScreenProblem[]) => string;
