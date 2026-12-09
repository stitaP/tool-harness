/**
 * Idle agents start the next app (`kanban swarm build <app> <app> …`).
 *
 * Incident, PortalForge 2026-12-08: the build works apps one after another. Every ready story on PortalForge waited on one
 * running card (US0258) for about 5 hours; five healthy NVIDIA agents sat idle the whole time while 9 other apps
 * (quilldeck, framecast, …) waited their turn with no board at all.
 *
 * Now, when the apps being built have free healthy agents and nothing those agents may start (every open card is blocked
 * or waits on running cards), and that has lasted `kanban.swarm_idle_minutes` (default 10), the build opens the NEXT app
 * next to them, up to `kanban.swarm_parallel_apps` apps at once (default 2; 1 = one after another, as before).
 *
 * Each app runs its own `runSwarm` loop on its own KanbanBoard instance (`kanbanView`: the Runtime seen through a proxy
 * whose `kanban` is that instance), so each loop's pin, worker set, project folder and worktrees stay its own, and the
 * workers' kanban tool calls land on their own app's board. The AppFleet is the registry shared by every loop:
 *  - one agent, one card, across all apps: an agent's `max` counts the cards it runs on every board of the build. A
 *    loop's tick() only starts cards whose agent has room left everywhere (`gate`), and after each Manager assignment a
 *    ready card whose agent is busy on another app moves to a free agent (`rebalance`).
 *  - the earlier app first: while an earlier app has startable cards, as many free agents as it has such cards are kept
 *    for it; a later app does not start cards on them.
 *  - a rate-limit cool-down seen by one loop holds in every loop.
 */
import type { Runtime } from "../runtime/runtime.js";
import { KanbanBoard, type Card } from "./board.js";
import { type SwarmAgent, type SwarmManager } from "./swarm.js";
/** One app's swarm loop, as the fleet sees it. */
export interface FleetLoop {
    slug: string;
    /** the board this loop works */
    board: string;
    /** the app's place in the build list: lower is earlier, and earlier apps come first */
    rank: number;
    K: KanbanBoard;
    /** the board's own ready(), before the fleet's gate */
    rawReady: () => Card[];
    /** the loop's Manager agents (health, cool-down), once its Manager exists */
    agents?: SwarmAgent[];
    mgr?: SwarmManager;
    restore: () => void;
}
export interface FleetOpts {
    /** minutes of "free agents, nothing they may start" before the next app opens (kanban.swarm_idle_minutes, default 10) */
    idleMinutes?: number;
    /** most apps worked at once (kanban.swarm_parallel_apps, default 2) */
    parallelApps?: number;
    /** the clock for idle time (tests) */
    now?: () => number;
    /** an agent's card limit from the config (max_parallel), or undefined when it is not a swarm agent */
    maxOf?: (agent: string) => number | undefined;
}
/** The swarm agents' card limits from the config: agents.<name>.swarm.max_parallel (default 2), enabled ones only. */
export declare function configMax(rt: Runtime): (agent: string) => number | undefined;
/** The Runtime with its own KanbanBoard: a second app's loop, design and workers use it and never move another loop's pin. */
export declare function kanbanView(rt: Runtime): Runtime;
export declare class AppFleet {
    readonly idleMs: number;
    readonly limit: number;
    private now;
    private maxOf;
    private loops;
    private idleSince;
    /** apps started and not finished (design, approval, swarm, videos) */
    readonly apps: Set<string>;
    /** apps started whose swarm loop has not joined yet: no idle time counts meanwhile */
    private opening;
    constructor(o?: FleetOpts);
    static fromConfig(rt: Runtime, now?: () => number): AppFleet;
    get joined(): readonly FleetLoop[];
    started(slug: string): void;
    ended(slug: string): void;
    /**
     * A swarm loop starts on board `board`: its tick() starts only cards whose agent has room on every board of the build and
     * is not kept for an earlier app. Call `leave` when the loop ends.
     */
    join(slug: string, board: string, rank: number, K: KanbanBoard): FleetLoop;
    /** The loop's Manager exists: the fleet reads its agents and adds its own step after every assignment. */
    attach(loop: FleetLoop, mgr: SwarmManager): void;
    /**
     * The critical-path watcher (critical-path.ts) races a stuck card on a "free" agent of its own board: an agent busy on
     * another app, or kept for an earlier app, is not free.
     */
    private wrapCritical;
    leave(loop: FleetLoop): void;
    private known;
    private max;
    private running;
    /** cards each agent runs now on the build's boards (all of them, or all but one) */
    busyByAgent(exceptBoard?: string): Record<string, number>;
    busy(name: string): number;
    /** May this agent take a card for this loop's earlier apps? healthy there and not cooling down */
    private usableBy;
    /**
     * Free agents kept for apps earlier than `loop`: an earlier app with N startable cards keeps N free agents (the cards'
     * own agents first), so its cards start before more cards of a later app.
     */
    reserved(loop: FleetLoop): Set<string>;
    /** What tick() may start on this loop's board: within each agent's room on every board, never on agents kept for earlier apps. */
    gate(loop: FleetLoop, cards: Card[]): Card[];
    /** a rate-limit cool-down one loop saw holds in every loop (one provider account) */
    private shareCooling;
    /**
     * After the Manager assigned: a startable card whose agent is busy on another app (or kept for an earlier app) moves to an
     * agent that is free everywhere. The Manager counts only its own board, so it would leave the card on the busy agent.
     */
    rebalance(loop: FleetLoop, mgr: SwarmManager): number;
    /**
     * The build is stalled when some agent is free on every board, no app it works has a card anyone may start now (or one
     * that only waits out a back-off), and cards are running (the stalled cards wait on them).
     */
    stall(): {
        idle: boolean;
        why: string;
    };
    /**
     * Call regularly: the reason to open the next app once the build has been stalled for `idleMs`, else null. No time
     * counts while an app is still opening (design, approval, probe).
     */
    shouldOpen(): string | null;
    /** start counting idle time again; returns where it was (rearm puts it back when the opened app was skipped) */
    resetIdle(): number | null;
    rearm(since: number | null): void;
}
export interface AppJob<R> {
    slug: string;
    /** a STOP-ALL file: no more apps start (running ones go on, as before) */
    stopRequested?: () => boolean;
    /** build the app; null when it was skipped (already built, no design) */
    run: (how: {
        parallel: boolean;
        why?: string;
    }) => Promise<R | null>;
}
/**
 * Run the apps in order: the next one starts when none is running, or, while fewer than `fleet.limit` run, when the fleet
 * reports the build stalled. Results come back in the apps' order (null for a skipped app). An abort stops opening apps and
 * waits for the running ones (each runSwarm ends on the same signal).
 */
export declare function runAppQueue<R>(jobs: AppJob<R>[], fleet: AppFleet, o?: {
    signal?: AbortSignal;
    pollMs?: number;
    log?: (l: string) => void;
}): Promise<(R | null)[]>;
