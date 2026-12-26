export declare const LABEL = "buildbanyan";
export declare function repoName(v: unknown): string;
export declare function gh(args: string[], input?: string): Promise<string>;
/** Write the two files a repository needs: builds from issues, and a cloud session that opens the app. */
export declare function writeSetup(dir: string, url: string, model: string): {
    files: string[];
    second: boolean;
};
export interface CloudSession {
    number: number;
    title: string;
    url: string;
    state: "waiting" | "working" | "ready" | "failed" | "merged" | "closed";
    pull?: string;
    run?: string;
    updated: string;
}
/** A session is an issue with the label, the pull request made from it and its latest run. Pure, so it can be tested. */
export declare function joinSessions(issues: any[], pulls: any[], runs: any[]): CloudSession[];
export declare const repos: () => Promise<string[]>;
export declare function cloudSessions(repo: string): Promise<{
    repo: string;
    ready: boolean;
    open: string;
    sessions: CloudSession[];
}>;
export declare function startCloud(repo: string, task: string): Promise<{
    url: string;
}>;
export declare function replyCloud(repo: string, number: number, text: string): Promise<{
    url: string;
}>;
