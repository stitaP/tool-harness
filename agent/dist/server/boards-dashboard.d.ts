export interface AgentActivity {
    start: number;
    done: number;
    failed: number;
    cool: number;
    bench: number;
    last?: string;
}
export interface BoardRow {
    profile: string;
    id: string;
    name: string;
    project?: string;
    active: boolean;
    archived: boolean;
    draft: boolean;
    agents?: string[];
    use_free_agents?: boolean;
    total: number;
    done: number;
    counts: Record<string, number>;
    running: {
        key?: string;
        title: string;
        assignee?: string;
    }[];
    swarm?: {
        last?: string;
        agents: Record<string, AgentActivity>;
        done24: number;
        failed24: number;
    };
    jobs: {
        pid: number;
        elapsed: string;
        command: string;
    }[];
}
export interface Dashboard {
    at: string;
    boards: BoardRow[];
    jobs: {
        pid: number;
        profile: string;
        elapsed: string;
        command: string;
    }[];
}
/** ~/.stitap whether `home` is it or one of its profiles. */
export declare function stitapRoot(home: string): string;
/** Running harness processes: pid, elapsed time, profile and the command after the profile. */
export declare function harnessJobs(): Dashboard["jobs"];
export declare function allBoards(home: string, now?: number): Dashboard;
