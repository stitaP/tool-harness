import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "./board.js";
import type { SwarmAgent, SwarmManager } from "./swarm.js";
import { type AgentRecords } from "./swarm.js";
import { type Worktree } from "../runtime/worktree.js";
type CardLike = Pick<Card, "id" | "status" | "depends_on"> & {
    key?: string;
    type?: string;
};
/** How many open (not done, not epic) cards wait on each open card, directly or through other cards. */
export declare function blockingCounts(cards: CardLike[]): Map<string, number>;
/** `freeAgents`: healthy agents with no card running; `startable`: ids of the cards that could start now. */
export interface CriticalOpts {
    min: number;
    freeAgents: number;
    startable: string[];
}
/**
 * Ready or running cards that block at least `min` open cards while most free agents have nothing they may start (the
 * cards that could start besides this one leave more than half of the free agents idle); the biggest hub first.
 */
export declare function criticalCards<C extends CardLike>(cards: C[], o: CriticalOpts): {
    card: C;
    blocks: number;
}[];
export interface SpeedOpts {
    now: number;
    usage?: {
        session_id?: string;
        model: string;
        created_at: number;
    }[];
    records?: AgentRecords;
    kind?: string;
    mainModel?: string;
    windowMs?: number;
}
/**
 * How long the agent takes to answer now, in ms (lower is faster): the median gap between consecutive requests of one
 * session on its model in the last 30 minutes (at least 3 gaps), else the probe time, else 60 s. Infinity while cooling.
 */
export declare function agentSpeedMs(a: SwarmAgent, o: SpeedOpts): number;
/** Healthy agents for a critical card, fastest first. The record on the card's kind breaks near-ties, strengths exact ones. */
export declare function fastestAgents(agents: SwarmAgent[], o: SpeedOpts): {
    agent: SwarmAgent;
    ms: number;
    score: number;
}[];
export interface RaceDeps {
    now(): number;
    /** run one attempt of the card on `agent` in `cwd`; resolves when the session ends */
    runAttempt(c: Card, agent: string, cwd: string, onSession: (sid: string) => void): Promise<{
        sessionId: string;
        final: string;
    }>;
    /** the card's check in `cwd` */
    check(c: Card, cwd: string): Promise<{
        ok: boolean;
        out: string;
    }>;
    /** stop a session (the race copy that lost) */
    interrupt(sid: string): void;
    /** stop the card's running board attempt without counting it; resolves once the worker has let go of the card */
    stopAttempt(c: Card): Promise<boolean>;
    createWorktree(base: string, name: string): Promise<Worktree>;
    removeWorktree(w: Pick<Worktree, "root" | "path" | "branch">): Promise<void>;
}
interface Race {
    card: string;
    key: string;
    agent: string;
    from: string;
    wt: Worktree;
    sid?: string;
    done: Promise<void>;
    aborted: boolean;
}
/** The Manager's critical-path watcher: one per swarm run. */
export declare class CriticalPath {
    private rt;
    private mgr;
    private out;
    readonly races: Map<string, Race>;
    /** cards raced or reassigned this run (once per card) */
    private handled;
    /** cards whose next finish the run loop must not count: the attempt was stopped by us, or we credited the winner */
    private skip;
    private announced;
    private lastTool;
    private resolving;
    readonly deps: RaceDeps;
    constructor(rt: Runtime, mgr: SwarmManager, out?: (l: string) => void, deps?: Partial<RaceDeps>);
    private get kc();
    get min(): number;
    get raceMs(): number;
    get mode(): "race" | "reassign" | "off";
    /** Agents with a race copy in hand. */
    racing(name: string): number;
    busy(): boolean;
    /** The run loop saw this card leave "running": true when that finish must not be counted (we stopped or credited it). */
    consume(id: string): boolean;
    /** Tool events: progress of the card whose session made them; race sessions also go to the timeline. */
    noteEvent(ev: any): void;
    private cooling;
    /** Healthy agents with no card running, not cooling, not racing; `strict`: also no startable card waiting for them. */
    freeAgents(strict?: boolean): SwarmAgent[];
    /** Critical cards on the board now, the biggest hub first. */
    critical(): {
        card: Card;
        blocks: number;
    }[];
    speedOpts(kind: string): SpeedOpts;
    /** The fastest of `candidates` for card `c`, logged once per card and agent as a critical decision. */
    pick(c: Card, blocks: number, candidates: SwarmAgent[]): SwarmAgent | undefined;
    /** When the card's attempt last showed progress: a tool call or model usage of its session, else its start. */
    lastProgress(c: Card): number;
    /** One run-loop step: race or reassign critical cards that made no progress; end races whose card finished. */
    tick(): Promise<void>;
    /** Stop the slow attempt cleanly and hand the card to `to` (it continues in the same worktree). */
    reassign(c: Card, to: SwarmAgent, blocks: number, mins: number, why: string): Promise<void>;
    /** Start a second copy of the card on `to` in its own worktree; resolves once it is running. */
    startRace(c: Card, to: SwarmAgent, blocks: number, mins: number): Promise<Race | undefined>;
    /** The race copy passed its check: stop the first attempt, move the card to the race worktree, complete and merge it. */
    private win;
    /** End of the run: stop the race copies and remove their worktrees. */
    stop(): Promise<void>;
}
export {};
