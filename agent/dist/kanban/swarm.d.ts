import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "./board.js";
import type { AgentDef } from "../config.js";
import { CriticalPath } from "./critical-path.js";
export type Kind = "ui" | "backend" | "ml" | "tests" | "docs" | "research" | "general";
export declare function kindOf(c: Pick<Card, "title" | "summary">): Kind;
export interface SwarmAgent {
    name: string;
    def: AgentDef;
    strengths: string[];
    max: number;
    healthy: boolean;
    fails: number; /** cards finished / failed on this project (its timeline) */
    done?: number;
    failed?: number;
}
export interface SwarmAgentInfo {
    name: string;
    enabled: boolean;
    strengths: string[];
    max_parallel: number;
    manager: boolean;
    model: string;
    base_url: string;
    api_key_env?: string;
    has_key: boolean;
}
export interface SwarmProbeResult extends SwarmAgentInfo {
    healthy: boolean;
    status: number;
    ms: number;
    reply?: string;
    error?: string;
    at: number;
}
/** All configured swarm agents (enabled and disabled), with key presence status (never secret values). */
export declare function allSwarmAgentDefs(rt: Runtime): SwarmAgentInfo[];
export declare function swarmAgents(rt: Runtime): SwarmAgent[];
/**
 * One short request per agent; an agent that does not answer within `ms` is benched (it is checked again later, see
 * runSwarm). A rate limit (429) or server error is retried twice with a pause: a shared key that is briefly over its
 * limit benched the two best agents for a whole run (GridSight, 2026-11-28).
 */
export declare function probeAgents(rt: Runtime, agents: SwarmAgent[], ms?: number): Promise<void>;
/** Interactive probe/test for configured swarm agents (including disabled ones) with response text and latency. */
export declare function testSwarmAgents(rt: Runtime, opts?: {
    only?: string[];
    prompt?: string;
    timeoutMs?: number;
}): Promise<SwarmProbeResult[]>;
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
    /** agents working a race copy of a critical card (agent → card key): they take no other card meanwhile (critical-path.ts) */
    readonly racing: Map<string, string>;
    /** the critical-path watcher of this run (critical-path.ts); without it assign() has no critical cards */
    critical?: CriticalPath;
    constructor(rt: Runtime, agents: SwarmAgent[], project: string);
    /**
     * An agent that has finished nothing on this project and failed at least `limit` cards is benched for the run, as long as
     * another healthy agent is left; its waiting cards go to agents that finish (GridSight, 2026-11-28: MiniMax and Laguna
     * made 465 tool calls and finished no card, while Mistral and Nemotron finished six).
     */
    /** cards this agent finished on the board (any run, swarm or not) */
    doneOnBoard(name: string): number;
    benchNonFinishers(limit?: number): string[];
    /**
     * A blocked card gets one second chance: it moves to the healthy agent that finishes the most (this project first, then
     * its record across apps), with fresh attempts. A card is rescued once; after that it waits for a person.
     */
    rescueBlocked(): string[];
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
    signal?: AbortSignal;
    log?: (line: string) => void; /** called once the run's Manager exists (buildApps: the parallel-apps registry wraps its assignment) */
    onManager?: (mgr: SwarmManager) => void;
}
/** HTTP 429 / "rate limited": wait and retry, never a reason to bench. */
/** How long an agent takes no new cards after a rate limit. */
export declare const COOL_MS: number;
export declare function isRateLimit(result?: string): boolean;
/** A card result caused by the provider, not the agent: these never count against its record or bench it. A rate limit
 *  (HTTP 429) is one: two swarms on one NVIDIA account hit it within seconds (pixel4a-lab, 2026-11-29). */
export declare function isModelError(result?: string): boolean;
/** The folder whose git checkout the swarm prepares: the explicit one, else the active board's project, else a card's
 *  folder, else the current directory. */
export declare function swarmProjectDir(K: {
    boards: {
        projectOf(id?: string): string | undefined;
        activeId(): string;
    };
    list(): {
        cwd?: string;
    }[];
}, explicit?: string): string;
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
export declare function ensureRepo(dir: string, log?: (l: string) => void, o?: {
    stash?: boolean;
}): void;
export interface BuildAppsOpts extends SwarmRunOpts {
    searches?: number;
    videos?: boolean;
    videoDir?: string;
    stopFile?: string;
}
/**
 * Build several apps one after another with the swarm: for each project folder with a design doc (design/*.md), draft the
 * board from it (resumes an unfinished draft), approve it, run the swarm on it, then record its videos. A folder whose
 * .stitap/swarm-done exists is skipped; a STOP-ALL file next to the folders stops before the next app. When the running
 * app stalls with idle agents, the next app opens next to it (buildAppsHeld, parallel-apps.ts).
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
