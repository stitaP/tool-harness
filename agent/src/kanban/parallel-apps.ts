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
import { kindOf, type SwarmAgent, type SwarmManager } from "./swarm.js";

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
export function configMax(rt: Runtime): (agent: string) => number | undefined {
  return (name) => { const d = (rt.cfg.data.agents ?? {})[name]; return d?.swarm && d.swarm.enabled !== false ? Number(d.swarm.max_parallel ?? 2) : undefined; };
}

/** The Runtime with its own KanbanBoard: a second app's loop, design and workers use it and never move another loop's pin. */
export function kanbanView(rt: Runtime): Runtime {
  let K: KanbanBoard | undefined;
  // only `kanban` differs: every other read, call and write goes to the real Runtime (methods run with the view as `this`,
  // so a worker session started from this board gets ctx.rt.kanban = this board)
  const view = new Proxy(rt, { get: (t, p, r) => (p === "kanban" ? K : Reflect.get(t, p, r)) });
  K = new KanbanBoard(view);
  return view;
}

const cooling = (a: SwarmAgent) => ((a as any).coolUntil ?? 0) > Date.now();

export class AppFleet {
  readonly idleMs: number;
  readonly limit: number;
  private now: () => number;
  private maxOf: (agent: string) => number | undefined;
  private loops: FleetLoop[] = [];
  private idleSince: number | null = null;
  /** apps started and not finished (design, approval, swarm, videos) */
  readonly apps = new Set<string>();
  /** apps started whose swarm loop has not joined yet: no idle time counts meanwhile */
  private opening = new Set<string>();

  constructor(o: FleetOpts = {}) {
    this.idleMs = Math.max(0, Number(o.idleMinutes ?? 10)) * 60_000;
    this.limit = Math.max(1, Math.floor(Number(o.parallelApps ?? 2)) || 1);
    this.now = o.now ?? Date.now;
    this.maxOf = o.maxOf ?? (() => undefined);
  }
  static fromConfig(rt: Runtime, now?: () => number): AppFleet {
    const kc = (rt.cfg.data.kanban ?? {}) as any;
    return new AppFleet({ idleMinutes: kc.swarm_idle_minutes ?? 10, parallelApps: kc.swarm_parallel_apps ?? 2, maxOf: configMax(rt), now });
  }

  get joined(): readonly FleetLoop[] { return this.loops; }

  // ── app lifecycle (the scheduler) ─────────────────────────────
  started(slug: string): void { this.apps.add(slug); this.opening.add(slug); }
  ended(slug: string): void { this.apps.delete(slug); this.opening.delete(slug); }

  /**
   * A swarm loop starts on board `board`: its tick() starts only cards whose agent has room on every board of the build and
   * is not kept for an earlier app. Call `leave` when the loop ends.
   */
  join(slug: string, board: string, rank: number, K: KanbanBoard): FleetLoop {
    const own = Object.prototype.hasOwnProperty;
    const hadReady = own.call(K, "ready") ? (K as any).ready : undefined, hadTick = own.call(K, "tick") ? (K as any).tick : undefined;
    const rawReady = (hadReady ?? KanbanBoard.prototype.ready).bind(K) as () => Card[];
    const rawTick = (hadTick ?? KanbanBoard.prototype.tick).bind(K) as () => Promise<number>;
    let gating = 0;
    const loop: FleetLoop = {
      slug, board, rank, K, rawReady,
      restore: () => {
        if (hadReady) (K as any).ready = hadReady; else delete (K as any).ready;
        if (hadTick) (K as any).tick = hadTick; else delete (K as any).tick;
      },
    };
    // only tick() sees the gated list: the loop's "nothing can start" check and the Manager still see every startable card,
    // so a loop whose cards wait for a busy agent keeps going instead of ending
    (K as any).ready = () => (gating ? this.gate(loop, rawReady()) : rawReady());
    (K as any).tick = async () => { gating++; try { return await rawTick(); } finally { gating--; } };
    this.loops.push(loop);
    this.opening.delete(slug);
    this.idleSince = null;
    return loop;
  }

  /** The loop's Manager exists: the fleet reads its agents and adds its own step after every assignment. */
  attach(loop: FleetLoop, mgr: SwarmManager): void {
    loop.agents = mgr.agents; loop.mgr = mgr;
    const orig = mgr.assign;
    (mgr as any).assign = (...args: unknown[]) => {
      this.shareCooling(loop);
      this.wrapCritical(loop, mgr);
      const n = (orig as any).apply(mgr, args);
      let moved = 0;
      try { moved = this.rebalance(loop, mgr); } catch (e) { try { mgr.event("note", { what: "parallel apps rebalance failed", error: String((e as Error)?.message ?? e).slice(0, 200) }); } catch { /* best effort */ } }
      return typeof n === "number" ? n + moved : n;
    };
  }

  /**
   * The critical-path watcher (critical-path.ts) races a stuck card on a "free" agent of its own board: an agent busy on
   * another app, or kept for an earlier app, is not free.
   */
  private wrapCritical(loop: FleetLoop, mgr: SwarmManager): void {
    const crit = (mgr as any).critical;
    if (!crit || typeof crit.freeAgents !== "function" || crit.__fleet) return;
    const orig = crit.freeAgents.bind(crit);
    crit.freeAgents = (...args: unknown[]) => {
      const list = orig(...args) as SwarmAgent[];
      const all = this.busyByAgent(), keep = this.reserved(loop);
      return list.filter((a) => !keep.has(a.name) && (all[a.name] ?? 0) < a.max);
    };
    crit.__fleet = true;
  }

  leave(loop: FleetLoop): void {
    loop.restore();
    this.loops = this.loops.filter((x) => x !== loop);
    this.idleSince = null;
  }

  // ── the registry ──────────────────────────────────────────────
  private known(name?: string): name is string {
    return !!name && (this.maxOf(name) !== undefined || this.loops.some((l) => l.agents?.some((a) => a.name === name)));
  }
  private max(name: string): number {
    for (const l of this.loops) { const a = l.agents?.find((x) => x.name === name); if (a) return a.max; }
    return this.maxOf(name) ?? 1;
  }
  private running(): Card[] {
    const seen = new Set<string>(), out: Card[] = [];
    for (const l of this.loops) {
      if (seen.has(l.board)) continue; seen.add(l.board);
      out.push(...l.K.list("running", l.board).filter((c) => c.type !== "epic"));
    }
    return out;
  }
  /** cards each agent runs now on the build's boards (all of them, or all but one) */
  busyByAgent(exceptBoard?: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of this.running()) if (c.assignee && c.board !== exceptBoard) out[c.assignee] = (out[c.assignee] ?? 0) + 1;
    // an agent racing a copy of a critical card (critical-path.ts) is working that card too
    for (const l of this.loops) if (l.board !== exceptBoard) for (const name of ((l.mgr as any)?.racing as Map<string, string> | undefined)?.keys() ?? []) out[name] = (out[name] ?? 0) + 1;
    return out;
  }
  busy(name: string): number { return this.busyByAgent()[name] ?? 0; }

  /** May this agent take a card for this loop's earlier apps? healthy there and not cooling down */
  private usableBy(l: FleetLoop, name: string): boolean {
    if (!l.agents) return this.known(name);
    const a = l.agents.find((x) => x.name === name);
    return !!a && a.healthy && !cooling(a);
  }

  /**
   * Free agents kept for apps earlier than `loop`: an earlier app with N startable cards keeps N free agents (the cards'
   * own agents first), so its cards start before more cards of a later app.
   */
  reserved(loop: FleetLoop): Set<string> {
    const out = new Set<string>();
    const busy = this.busyByAgent();
    const free = (n: string) => (busy[n] ?? 0) < this.max(n);
    const names = [...new Set(this.loops.flatMap((l) => l.agents?.map((a) => a.name) ?? []))];
    for (const e of this.loops.filter((x) => x.rank < loop.rank).sort((x, y) => x.rank - y.rank)) {
      const pend = e.rawReady().filter((c) => c.type !== "epic");
      let n = pend.length; if (!n) continue;
      for (const c of pend) { const a = c.assignee; if (n > 0 && this.known(a) && !out.has(a) && free(a) && this.usableBy(e, a)) { out.add(a); n--; } }
      for (const a of names) { if (n <= 0) break; if (!out.has(a) && free(a) && this.usableBy(e, a)) { out.add(a); n--; } }
    }
    return out;
  }

  /** What tick() may start on this loop's board: within each agent's room on every board, never on agents kept for earlier apps. */
  gate(loop: FleetLoop, cards: Card[]): Card[] {
    const busy = this.busyByAgent(), keep = this.reserved(loop), left: Record<string, number> = {}, out: Card[] = [];
    for (const c of cards) {
      const a = c.assignee;
      if (!this.known(a)) { out.push(c); continue; }   // a card for the local model or a non-swarm agent: not the fleet's
      if (keep.has(a)) continue;
      const l = left[a] ?? this.max(a) - (busy[a] ?? 0);
      if (l <= 0) continue;
      left[a] = l - 1; out.push(c);
    }
    return out;
  }

  /** a rate-limit cool-down one loop saw holds in every loop (one provider account) */
  private shareCooling(loop: FleetLoop): void {
    for (const a of loop.agents ?? []) {
      let until = (a as any).coolUntil ?? 0;
      for (const l of this.loops) for (const b of l.agents ?? []) if (b.name === a.name) until = Math.max(until, (b as any).coolUntil ?? 0);
      if (until > ((a as any).coolUntil ?? 0)) (a as any).coolUntil = until;
    }
  }

  /**
   * After the Manager assigned: a startable card whose agent is busy on another app (or kept for an earlier app) moves to an
   * agent that is free everywhere. The Manager counts only its own board, so it would leave the card on the busy agent.
   */
  rebalance(loop: FleetLoop, mgr: SwarmManager): number {
    if (!loop.agents?.length) return 0;
    const K = loop.K, all = this.busyByAgent(), elsewhere = this.busyByAgent(loop.board), keep = this.reserved(loop);
    const raw = loop.rawReady().filter((c) => c.type !== "epic");
    const pending: Record<string, number> = {};
    for (const c of raw) if (c.assignee) pending[c.assignee] = (pending[c.assignee] ?? 0) + 1;
    const load = (a: SwarmAgent) => ((all[a.name] ?? 0) + (pending[a.name] ?? 0)) / Math.max(1, a.max);
    const free = (a: SwarmAgent) => a.healthy && !cooling(a) && !keep.has(a.name) && (all[a.name] ?? 0) + (pending[a.name] ?? 0) < a.max;
    let moved = 0;
    for (const c of raw) {
      const from = c.assignee;
      if (!this.known(from)) continue;
      const kept = keep.has(from), away = (elsewhere[from] ?? 0) > 0 && (all[from] ?? 0) >= this.max(from);
      if (!kept && !away) continue;   // busy on this board only: the Manager's own queueing
      const kind = kindOf(c), fits = (a: SwarmAgent) => (a.strengths.includes(kind) ? 1 : a.strengths.includes("general") ? 0.5 : 0);
      const to = loop.agents.filter((a) => a.name !== from && free(a)).sort((x, y) => load(x) - load(y) || fits(y) - fits(x))[0];
      if (!to) continue;
      const why = kept ? `${from} is kept for an earlier app's startable card` : `${from} is working a card on another app`;
      K.update(c.id, { assignee: to.name }, { by: "manager", reason: `parallel apps: ${why} → ${to.name}` });
      mgr.event("assign", { card: c.key, kind, agent: to.name, from, parallel: why });
      pending[from] = (pending[from] ?? 1) - 1; pending[to.name] = (pending[to.name] ?? 0) + 1;
      moved++;
    }
    return moved;
  }

  // ── idle detection ────────────────────────────────────────────
  /**
   * The build is stalled when some agent is free on every board, no app it works has a card anyone may start now (or one
   * that only waits out a back-off), and cards are running (the stalled cards wait on them).
   */
  stall(): { idle: boolean; why: string } {
    if (!this.loops.length) return { idle: false, why: "no app running" };
    if (this.loops.some((l) => !l.agents)) return { idle: false, why: "an app is still starting" };
    const t = Date.now();
    for (const l of this.loops) {
      if (l.rawReady().some((c) => c.type !== "epic")) return { idle: false, why: `${l.slug} has cards to start` };
      if (l.K.list("ready", l.board).some((c) => c.type !== "epic" && (c.retry_after ?? 0) > t)) return { idle: false, why: `${l.slug} has cards in a back-off` };
    }
    const running = this.running();
    if (!running.length) return { idle: false, why: "no card running" };
    const busy = this.busyByAgent();
    const names = [...new Set(this.loops.flatMap((l) => l.agents!.filter((a) => a.healthy && !cooling(a)).map((a) => a.name)))];
    const free = names.filter((n) => (busy[n] ?? 0) < this.max(n));
    if (!free.length) return { idle: false, why: "every agent is busy" };
    const boards = [...new Set(this.loops.map((l) => l.board))];
    const waiting = this.loops.filter((l) => boards.includes(l.board)).flatMap((l) => l.K.list(undefined, l.board)).filter((c) => c.type !== "epic" && (c.status === "ready" || c.status === "blocked")).length;
    return { idle: true, why: `${free.length} free agent(s) (${free.join(", ")}) and nothing they may start on ${this.loops.map((l) => l.slug).join(", ")}: ${running.map((c) => c.key ?? c.id).join(", ")} running, ${waiting} card(s) blocked or waiting on them` };
  }

  /**
   * Call regularly: the reason to open the next app once the build has been stalled for `idleMs`, else null. No time
   * counts while an app is still opening (design, approval, probe).
   */
  shouldOpen(): string | null {
    const t = this.now();
    if (this.opening.size) { this.idleSince = null; return null; }
    const s = this.stall();
    if (!s.idle) { this.idleSince = null; return null; }
    if (this.idleSince === null) this.idleSince = t;
    if (t - this.idleSince < this.idleMs) return null;
    return `${s.why}, for ${Math.round((t - this.idleSince) / 60_000)} min`;
  }
  /** start counting idle time again; returns where it was (rearm puts it back when the opened app was skipped) */
  resetIdle(): number | null { const p = this.idleSince; this.idleSince = null; return p; }
  rearm(since: number | null): void { if (since !== null && this.idleSince === null) this.idleSince = since; }
}

export interface AppJob<R> {
  slug: string;
  /** a STOP-ALL file: no more apps start (running ones go on, as before) */
  stopRequested?: () => boolean;
  /** build the app; null when it was skipped (already built, no design) */
  run: (how: { parallel: boolean; why?: string }) => Promise<R | null>;
}

const sleepOrAbort = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => {
  if (signal?.aborted) return r();
  const done = () => { clearTimeout(t); signal?.removeEventListener("abort", done); r(); };
  const t = setTimeout(done, ms);
  signal?.addEventListener("abort", done, { once: true });
});

/**
 * Run the apps in order: the next one starts when none is running, or, while fewer than `fleet.limit` run, when the fleet
 * reports the build stalled. Results come back in the apps' order (null for a skipped app). An abort stops opening apps and
 * waits for the running ones (each runSwarm ends on the same signal).
 */
export async function runAppQueue<R>(jobs: AppJob<R>[], fleet: AppFleet, o: { signal?: AbortSignal; pollMs?: number; log?: (l: string) => void } = {}): Promise<(R | null)[]> {
  const log = o.log ?? ((l: string) => console.log(l));
  const results: (R | null)[] = jobs.map(() => null);
  const active = new Map<number, Promise<void>>();
  let next = 0, halted = false, failure: unknown;
  const start = (i: number, parallel: boolean, why?: string, idleWas: number | null = null) => {
    const j = jobs[i];
    fleet.started(j.slug);
    const p = (async () => {
      try { results[i] = await j.run({ parallel, why }); if (parallel && results[i] === null) fleet.rearm(idleWas); }
      catch (e) { failure ??= e; log(`${j.slug}: failed: ${(e as Error)?.message ?? e}`); }
      finally { fleet.ended(j.slug); active.delete(i); }
    })();
    active.set(i, p);
  };
  const stopBefore = (i: number) => { if (!jobs[i].stopRequested?.()) return false; log(`STOP-ALL: stopping before ${jobs[i].slug}`); halted = true; return true; };
  for (;;) {
    if (o.signal?.aborted || failure !== undefined) halted = true;
    if (!halted && !active.size) {
      if (next >= jobs.length) break;
      if (!stopBefore(next)) start(next++, false);
      continue;
    }
    if (!active.size) break;
    await Promise.race([...active.values(), sleepOrAbort(o.pollMs ?? 30_000, o.signal)]);
    if (halted || o.signal?.aborted || failure !== undefined || !active.size || active.size >= fleet.limit || next >= jobs.length) continue;
    const why = fleet.shouldOpen();
    if (!why || stopBefore(next)) continue;
    const idleWas = fleet.resetIdle();
    log(`parallel: starting ${jobs[next].slug} next to ${[...fleet.apps].join(", ")} (${active.size + 1} of at most ${fleet.limit} apps at once): ${why}`);
    start(next++, true, why, idleWas);
  }
  await Promise.allSettled([...active.values()]);
  if (failure !== undefined) throw failure;
  return results;
}
