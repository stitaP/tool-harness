import { KanbanBoard } from "./board.js";
import { kindOf } from "./swarm.js";
/** The swarm agents' card limits from the config: agents.<name>.swarm.max_parallel (default 2), enabled ones only. */
export function configMax(rt) {
    return (name) => { const d = (rt.cfg.data.agents ?? {})[name]; return d?.swarm && d.swarm.enabled !== false ? Number(d.swarm.max_parallel ?? 2) : undefined; };
}
/** The Runtime with its own KanbanBoard: a second app's loop, design and workers use it and never move another loop's pin. */
export function kanbanView(rt) {
    let K;
    // only `kanban` differs: every other read, call and write goes to the real Runtime (methods run with the view as `this`,
    // so a worker session started from this board gets ctx.rt.kanban = this board)
    const view = new Proxy(rt, { get: (t, p, r) => (p === "kanban" ? K : Reflect.get(t, p, r)) });
    K = new KanbanBoard(view);
    return view;
}
const cooling = (a) => (a.coolUntil ?? 0) > Date.now();
export class AppFleet {
    idleMs;
    limit;
    now;
    maxOf;
    loops = [];
    idleSince = null;
    /** apps started and not finished (design, approval, swarm, videos) */
    apps = new Set();
    /** apps started whose swarm loop has not joined yet: no idle time counts meanwhile */
    opening = new Set();
    constructor(o = {}) {
        this.idleMs = Math.max(0, Number(o.idleMinutes ?? 10)) * 60_000;
        this.limit = Math.max(1, Math.floor(Number(o.parallelApps ?? 2)) || 1);
        this.now = o.now ?? Date.now;
        this.maxOf = o.maxOf ?? (() => undefined);
    }
    static fromConfig(rt, now) {
        const kc = (rt.cfg.data.kanban ?? {});
        return new AppFleet({ idleMinutes: kc.swarm_idle_minutes ?? 10, parallelApps: kc.swarm_parallel_apps ?? 2, maxOf: configMax(rt), now });
    }
    get joined() { return this.loops; }
    // ── app lifecycle (the scheduler) ─────────────────────────────
    started(slug) { this.apps.add(slug); this.opening.add(slug); }
    ended(slug) { this.apps.delete(slug); this.opening.delete(slug); }
    /**
     * A swarm loop starts on board `board`: its tick() starts only cards whose agent has room on every board of the build and
     * is not kept for an earlier app. Call `leave` when the loop ends.
     */
    join(slug, board, rank, K) {
        const own = Object.prototype.hasOwnProperty;
        const hadReady = own.call(K, "ready") ? K.ready : undefined, hadTick = own.call(K, "tick") ? K.tick : undefined;
        const rawReady = (hadReady ?? KanbanBoard.prototype.ready).bind(K);
        const rawTick = (hadTick ?? KanbanBoard.prototype.tick).bind(K);
        let gating = 0;
        const loop = {
            slug, board, rank, K, rawReady,
            restore: () => {
                if (hadReady)
                    K.ready = hadReady;
                else
                    delete K.ready;
                if (hadTick)
                    K.tick = hadTick;
                else
                    delete K.tick;
            },
        };
        // only tick() sees the gated list: the loop's "nothing can start" check and the Manager still see every startable card,
        // so a loop whose cards wait for a busy agent keeps going instead of ending
        K.ready = () => (gating ? this.gate(loop, rawReady()) : rawReady());
        K.tick = async () => { gating++; try {
            return await rawTick();
        }
        finally {
            gating--;
        } };
        this.loops.push(loop);
        this.opening.delete(slug);
        this.idleSince = null;
        return loop;
    }
    /** The loop's Manager exists: the fleet reads its agents and adds its own step after every assignment. */
    attach(loop, mgr) {
        loop.agents = mgr.agents;
        loop.mgr = mgr;
        const orig = mgr.assign;
        mgr.assign = (...args) => {
            this.shareCooling(loop);
            this.wrapCritical(loop, mgr);
            const n = orig.apply(mgr, args);
            let moved = 0;
            try {
                moved = this.rebalance(loop, mgr);
            }
            catch (e) {
                try {
                    mgr.event("note", { what: "parallel apps rebalance failed", error: String(e?.message ?? e).slice(0, 200) });
                }
                catch { /* best effort */ }
            }
            return typeof n === "number" ? n + moved : n;
        };
    }
    /**
     * The critical-path watcher (critical-path.ts) races a stuck card on a "free" agent of its own board: an agent busy on
     * another app, or kept for an earlier app, is not free.
     */
    wrapCritical(loop, mgr) {
        const crit = mgr.critical;
        if (!crit || typeof crit.freeAgents !== "function" || crit.__fleet)
            return;
        const orig = crit.freeAgents.bind(crit);
        crit.freeAgents = (...args) => {
            const list = orig(...args);
            const all = this.busyByAgent(), keep = this.reserved(loop);
            return list.filter((a) => !keep.has(a.name) && (all[a.name] ?? 0) < a.max);
        };
        crit.__fleet = true;
    }
    leave(loop) {
        loop.restore();
        this.loops = this.loops.filter((x) => x !== loop);
        this.idleSince = null;
    }
    // ── the registry ──────────────────────────────────────────────
    known(name) {
        return !!name && (this.maxOf(name) !== undefined || this.loops.some((l) => l.agents?.some((a) => a.name === name)));
    }
    max(name) {
        for (const l of this.loops) {
            const a = l.agents?.find((x) => x.name === name);
            if (a)
                return a.max;
        }
        return this.maxOf(name) ?? 1;
    }
    running() {
        const seen = new Set(), out = [];
        for (const l of this.loops) {
            if (seen.has(l.board))
                continue;
            seen.add(l.board);
            out.push(...l.K.list("running", l.board).filter((c) => c.type !== "epic"));
        }
        return out;
    }
    /** cards each agent runs now on the build's boards (all of them, or all but one) */
    busyByAgent(exceptBoard) {
        const out = {};
        for (const c of this.running())
            if (c.assignee && c.board !== exceptBoard)
                out[c.assignee] = (out[c.assignee] ?? 0) + 1;
        // an agent racing a copy of a critical card (critical-path.ts) is working that card too
        for (const l of this.loops)
            if (l.board !== exceptBoard)
                for (const name of l.mgr?.racing?.keys() ?? [])
                    out[name] = (out[name] ?? 0) + 1;
        return out;
    }
    busy(name) { return this.busyByAgent()[name] ?? 0; }
    /** May this agent take a card for this loop's earlier apps? healthy there and not cooling down */
    usableBy(l, name) {
        if (!l.agents)
            return this.known(name);
        const a = l.agents.find((x) => x.name === name);
        return !!a && a.healthy && !cooling(a);
    }
    /**
     * Free agents kept for apps earlier than `loop`: an earlier app with N startable cards keeps N free agents (the cards'
     * own agents first), so its cards start before more cards of a later app.
     */
    reserved(loop) {
        const out = new Set();
        const busy = this.busyByAgent();
        const free = (n) => (busy[n] ?? 0) < this.max(n);
        const names = [...new Set(this.loops.flatMap((l) => l.agents?.map((a) => a.name) ?? []))];
        for (const e of this.loops.filter((x) => x.rank < loop.rank).sort((x, y) => x.rank - y.rank)) {
            const pend = e.rawReady().filter((c) => c.type !== "epic");
            let n = pend.length;
            if (!n)
                continue;
            for (const c of pend) {
                const a = c.assignee;
                if (n > 0 && this.known(a) && !out.has(a) && free(a) && this.usableBy(e, a)) {
                    out.add(a);
                    n--;
                }
            }
            for (const a of names) {
                if (n <= 0)
                    break;
                if (!out.has(a) && free(a) && this.usableBy(e, a)) {
                    out.add(a);
                    n--;
                }
            }
        }
        return out;
    }
    /** What tick() may start on this loop's board: within each agent's room on every board, never on agents kept for earlier apps. */
    gate(loop, cards) {
        const busy = this.busyByAgent(), keep = this.reserved(loop), left = {}, out = [];
        for (const c of cards) {
            const a = c.assignee;
            if (!this.known(a)) {
                out.push(c);
                continue;
            } // a card for the local model or a non-swarm agent: not the fleet's
            if (keep.has(a))
                continue;
            const l = left[a] ?? this.max(a) - (busy[a] ?? 0);
            if (l <= 0)
                continue;
            left[a] = l - 1;
            out.push(c);
        }
        return out;
    }
    /** a rate-limit cool-down one loop saw holds in every loop (one provider account) */
    shareCooling(loop) {
        for (const a of loop.agents ?? []) {
            let until = a.coolUntil ?? 0;
            for (const l of this.loops)
                for (const b of l.agents ?? [])
                    if (b.name === a.name)
                        until = Math.max(until, b.coolUntil ?? 0);
            if (until > (a.coolUntil ?? 0))
                a.coolUntil = until;
        }
    }
    /**
     * After the Manager assigned: a startable card whose agent is busy on another app (or kept for an earlier app) moves to an
     * agent that is free everywhere. The Manager counts only its own board, so it would leave the card on the busy agent.
     */
    rebalance(loop, mgr) {
        if (!loop.agents?.length)
            return 0;
        const K = loop.K, all = this.busyByAgent(), elsewhere = this.busyByAgent(loop.board), keep = this.reserved(loop);
        const raw = loop.rawReady().filter((c) => c.type !== "epic");
        const pending = {};
        for (const c of raw)
            if (c.assignee)
                pending[c.assignee] = (pending[c.assignee] ?? 0) + 1;
        const load = (a) => ((all[a.name] ?? 0) + (pending[a.name] ?? 0)) / Math.max(1, a.max);
        const free = (a) => a.healthy && !cooling(a) && !keep.has(a.name) && (all[a.name] ?? 0) + (pending[a.name] ?? 0) < a.max;
        let moved = 0;
        for (const c of raw) {
            const from = c.assignee;
            if (!this.known(from))
                continue;
            const kept = keep.has(from), away = (elsewhere[from] ?? 0) > 0 && (all[from] ?? 0) >= this.max(from);
            if (!kept && !away)
                continue; // busy on this board only: the Manager's own queueing
            const kind = kindOf(c), fits = (a) => (a.strengths.includes(kind) ? 1 : a.strengths.includes("general") ? 0.5 : 0);
            const to = loop.agents.filter((a) => a.name !== from && free(a)).sort((x, y) => load(x) - load(y) || fits(y) - fits(x))[0];
            if (!to)
                continue;
            const why = kept ? `${from} is kept for an earlier app's startable card` : `${from} is working a card on another app`;
            K.update(c.id, { assignee: to.name }, { by: "manager", reason: `parallel apps: ${why} → ${to.name}` });
            mgr.event("assign", { card: c.key, kind, agent: to.name, from, parallel: why });
            pending[from] = (pending[from] ?? 1) - 1;
            pending[to.name] = (pending[to.name] ?? 0) + 1;
            moved++;
        }
        return moved;
    }
    // ── idle detection ────────────────────────────────────────────
    /**
     * The build is stalled when some agent is free on every board, no app it works has a card anyone may start now (or one
     * that only waits out a back-off), and cards are running (the stalled cards wait on them).
     */
    stall() {
        if (!this.loops.length)
            return { idle: false, why: "no app running" };
        if (this.loops.some((l) => !l.agents))
            return { idle: false, why: "an app is still starting" };
        const t = Date.now();
        for (const l of this.loops) {
            if (l.rawReady().some((c) => c.type !== "epic"))
                return { idle: false, why: `${l.slug} has cards to start` };
            if (l.K.list("ready", l.board).some((c) => c.type !== "epic" && (c.retry_after ?? 0) > t))
                return { idle: false, why: `${l.slug} has cards in a back-off` };
        }
        const running = this.running();
        if (!running.length)
            return { idle: false, why: "no card running" };
        const busy = this.busyByAgent();
        const names = [...new Set(this.loops.flatMap((l) => l.agents.filter((a) => a.healthy && !cooling(a)).map((a) => a.name)))];
        const free = names.filter((n) => (busy[n] ?? 0) < this.max(n));
        if (!free.length)
            return { idle: false, why: "every agent is busy" };
        const boards = [...new Set(this.loops.map((l) => l.board))];
        const waiting = this.loops.filter((l) => boards.includes(l.board)).flatMap((l) => l.K.list(undefined, l.board)).filter((c) => c.type !== "epic" && (c.status === "ready" || c.status === "blocked")).length;
        return { idle: true, why: `${free.length} free agent(s) (${free.join(", ")}) and nothing they may start on ${this.loops.map((l) => l.slug).join(", ")}: ${running.map((c) => c.key ?? c.id).join(", ")} running, ${waiting} card(s) blocked or waiting on them` };
    }
    /**
     * Call regularly: the reason to open the next app once the build has been stalled for `idleMs`, else null. No time
     * counts while an app is still opening (design, approval, probe).
     */
    shouldOpen() {
        const t = this.now();
        if (this.opening.size) {
            this.idleSince = null;
            return null;
        }
        const s = this.stall();
        if (!s.idle) {
            this.idleSince = null;
            return null;
        }
        if (this.idleSince === null)
            this.idleSince = t;
        if (t - this.idleSince < this.idleMs)
            return null;
        return `${s.why}, for ${Math.round((t - this.idleSince) / 60_000)} min`;
    }
    /** start counting idle time again; returns where it was (rearm puts it back when the opened app was skipped) */
    resetIdle() { const p = this.idleSince; this.idleSince = null; return p; }
    rearm(since) { if (since !== null && this.idleSince === null)
        this.idleSince = since; }
}
const sleepOrAbort = (ms, signal) => new Promise((r) => {
    if (signal?.aborted)
        return r();
    const done = () => { clearTimeout(t); signal?.removeEventListener("abort", done); r(); };
    const t = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
});
/**
 * Run the apps in order: the next one starts when none is running, or, while fewer than `fleet.limit` run, when the fleet
 * reports the build stalled. Results come back in the apps' order (null for a skipped app). An abort stops opening apps and
 * waits for the running ones (each runSwarm ends on the same signal).
 */
export async function runAppQueue(jobs, fleet, o = {}) {
    const log = o.log ?? ((l) => console.log(l));
    const results = jobs.map(() => null);
    const active = new Map();
    let next = 0, halted = false, failure;
    const start = (i, parallel, why, idleWas = null) => {
        const j = jobs[i];
        fleet.started(j.slug);
        const p = (async () => {
            try {
                results[i] = await j.run({ parallel, why });
                if (parallel && results[i] === null)
                    fleet.rearm(idleWas);
            }
            catch (e) {
                failure ??= e;
                log(`${j.slug}: failed: ${e?.message ?? e}`);
            }
            finally {
                fleet.ended(j.slug);
                active.delete(i);
            }
        })();
        active.set(i, p);
    };
    const stopBefore = (i) => { if (!jobs[i].stopRequested?.())
        return false; log(`STOP-ALL: stopping before ${jobs[i].slug}`); halted = true; return true; };
    for (;;) {
        if (o.signal?.aborted || failure !== undefined)
            halted = true;
        if (!halted && !active.size) {
            if (next >= jobs.length)
                break;
            if (!stopBefore(next))
                start(next++, false);
            continue;
        }
        if (!active.size)
            break;
        await Promise.race([...active.values(), sleepOrAbort(o.pollMs ?? 30_000, o.signal)]);
        if (halted || o.signal?.aborted || failure !== undefined || !active.size || active.size >= fleet.limit || next >= jobs.length)
            continue;
        const why = fleet.shouldOpen();
        if (!why || stopBefore(next))
            continue;
        const idleWas = fleet.resetIdle();
        log(`parallel: starting ${jobs[next].slug} next to ${[...fleet.apps].join(", ")} (${active.size + 1} of at most ${fleet.limit} apps at once): ${why}`);
        start(next++, true, why, idleWas);
    }
    await Promise.allSettled([...active.values()]);
    if (failure !== undefined)
        throw failure;
    return results;
}
