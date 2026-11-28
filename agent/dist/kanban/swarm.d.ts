import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "./board.js";
import type { AgentDef } from "../config.js";
export type Kind = "ui" | "backend" | "ml" | "tests" | "docs" | "research" | "general";
export declare function kindOf(c: Pick<Card, "title" | "summary">): Kind;
export interface SwarmAgent {
    name: string;
    def: AgentDef;
    strengths: string[];
    max: number;
    healthy: boolean;
    fails: number;
}
export declare function swarmAgents(rt: Runtime): SwarmAgent[];
/** One short tool-call request per agent; an agent that does not answer within `ms` is benched for this run. */
export declare function probeAgents(rt: Runtime, agents: SwarmAgent[], ms?: number): Promise<void>;
/** Each agent's track record by kind of card, kept in the capability wiki (<wiki>/agents/records.json) across runs and apps. */
export type AgentRecords = Record<string, Record<string, {
    done: number;
    failed: number;
    minutes: number[];
}>>;
export declare const swarmWikiDir: (rt: Runtime) => string;
export declare function loadRecords(rt: Runtime): AgentRecords;
/** Smoothed success rate of an agent on a kind of card (0.5 when it has no record yet). */
export declare const successRate: (r: AgentRecords, agent: string, kind: string) => number;
export declare class SwarmManager {
    private rt;
    readonly agents: SwarmAgent[];
    private project;
    readonly log: string;
    readonly records: AgentRecords;
    private started;
    constructor(rt: Runtime, agents: SwarmAgent[], project: string);
    event(type: string, data: Record<string, unknown>): void;
    /**
     * Give each ready card to an agent. An agent keeps a waiting card only while it has room to start it; otherwise the card
     * goes to the best agent with room. Strengths and track records are preferences, never a reason to leave an agent idle
     * (PrakritTattva fix, 2026-11-28: every card went to the one agent with "general" strength while the other did nothing).
     */
    assign(): number;
    /** An agent whose cards failed on model errors three times in a row is benched; its ready cards are reassigned. */
    noteResult(c: Card, ok: boolean, modelError: boolean): void;
}
/**
 * Hold the harness's background-ticker lock while the swarm runs, so a `harness serve` on the same profile (the web UI
 * with the live view) watches the board instead of also starting or re-queuing its cards.
 */
export declare function holdTicker(rt: Runtime): () => void;
export interface SwarmRunOpts {
    only?: string[]; /** run this many agents: the healthiest, fastest ones with the best records */
    count?: number; /** work this board (pinned for this process) instead of the active one */
    board?: string;
    project?: string;
    max?: number;
    intervalS?: number;
    minutes?: number;
    probeS?: number;
    probeOnly?: boolean;
    log?: (line: string) => void;
}
/** Run the active board with the swarm until it is finished, blocked, out of time or a STOP file appears. */
export declare function runSwarm(rt: Runtime, o?: SwarmRunOpts): Promise<{
    done: number;
    open: number;
    log: string;
    reason: string;
}>;
/** The harness repo's media/swarm folder (live view page and video recorder). */
export declare const swarmMediaDir: () => string;
/** Record the narrated time-lapse of a project's swarm build (16:9 and 9:16) with media/swarm/record.mjs. */
export declare function recordSwarmVideos(project: string, app: string, outDir: string, log?: (l: string) => void): Promise<void>;
/**
 * Cards build in their own git worktrees only when the app's checkout has a commit and no uncommitted changes; otherwise
 * every agent edits the same folder at once (GridSight, 2026-11-28: a fresh repo with no commit). Make the first commit
 * (with a .gitignore for the harness's own files) when there is none, and report a dirty checkout.
 */
export declare function ensureRepo(dir: string, log?: (l: string) => void): void;
export interface BuildAppsOpts extends SwarmRunOpts {
    searches?: number;
    videos?: boolean;
    videoDir?: string;
    stopFile?: string;
}
/**
 * Build several apps one after another with the swarm: for each project folder with a design doc (design/*.md), draft the
 * board from it (resumes an unfinished draft), approve it, run the swarm on it, then record its videos. A folder whose
 * .stitap/swarm-done exists is skipped; a STOP-ALL file next to the folders stops before the next app.
 */
export declare function buildApps(rt: Runtime, dirs: string[], o?: BuildAppsOpts): Promise<{
    app: string;
    done: number;
    open: number;
    reason: string;
}[]>;
/**
 * Record a swarm run in the capability wiki, next to the module pages, so later runs and later apps learn from it:
 *   wiki/swarm/<app>.md       who built which card, how long, retries, benched agents, modules recorded for reuse
 *   wiki/agents/<agent>.md    each agent's track record by kind of card (done, failed, typical minutes), across apps
 *   wiki/agents/records.json  the same numbers the Manager reads when it assigns cards
 * Written from the timeline and the board, never by a model: these pages are facts.
 */
/** How well the swarm ran cards at the same time, from its timeline and the board. */
export declare function concurrency(evs: any[], cards: {
    key?: string;
    comments?: {
        text: string;
    }[];
}[]): {
    peak: number;
    parallelMin: number;
    busyMin: number;
    agentsAtOnce: number;
    merged: number;
    conflicts: number;
    finished: number;
};
export declare function writeSwarmWiki(rt: Runtime, project: string, mgr: SwarmManager): string[];
