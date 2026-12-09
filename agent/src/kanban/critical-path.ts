/**
 * Critical path for the swarm: a card that most other open cards wait on goes to the fastest healthy agent, and when it
 * makes no progress a second agent races it in its own worktree.
 *
 * Why (PortalForge, 2026-12-08): story US0258 was a hub, 46 ready stories waited on it directly or through other cards.
 * It was assigned to mistral while NVIDIA was overloaded (503s, rate limits, a stream that stopped for 240 s). For about
 * 5 hours only that card could run and five healthy agents (nemotron, minimax, kimi, laguna) sat idle; when mistral's
 * attempt finally failed, laguna finished the card in 38 minutes.
 *
 * What happens now:
 * - A ready or running card is CRITICAL when at least kanban.swarm_critical_min (default 5) open cards wait on it,
 *   directly or through other cards (depends_on, followed transitively; done cards are not counted), and most free
 *   agents have nothing they may start.
 * - The Manager gives a critical card to the healthy agent answering fastest now (recent request latency from the usage
 *   table, else the probe time; cooling or recently throttled agents lose; the record on this kind breaks near-ties and
 *   strengths only break exact ties), instead of the usual strength/load matching.
 * - A critical card that has run kanban.swarm_race_minutes (default 20) with no tool call and no model usage of its
 *   session is raced: a free, fast, healthy agent works a second copy of the card in its own worktree (branch
 *   kanban-race/<KEY>-<agent>, from the main checkout). The first copy whose check passes wins: when the race copy passes,
 *   the slow attempt is stopped (not counted against it), its worktree and branch are removed, the card moves to the race
 *   worktree and goes through the board's own `complete` (definition of done, regressions) and worktree merge. When the
 *   original finishes first, the race session is interrupted and its worktree and branch removed.
 * - kanban.swarm_race: "race" (default), "reassign" (stop the slow attempt and hand the card to the fastest free agent,
 *   which continues in the same worktree) or "off". Cards without a check, and boards without kanban.worktrees, are
 *   reassigned instead of raced: without a check there is no fair winner, without worktrees both copies would share one
 *   checkout.
 * Every step is in the swarm timeline (events critical, race, race-won, race-lost, reassign) and the build log.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "./board.js";
import type { SwarmAgent, SwarmManager } from "./swarm.js";
import { COOL_MS, kindOf, successRate, type AgentRecords } from "./swarm.js";
import { createWorktree, removeWorktree, type Worktree } from "../runtime/worktree.js";

type CardLike = Pick<Card, "id" | "status" | "depends_on"> & { key?: string; type?: string };

/** How many open (not done, not epic) cards wait on each open card, directly or through other cards. */
export function blockingCounts(cards: CardLike[]): Map<string, number> {
  const open = cards.filter((c) => c.status !== "done" && c.type !== "epic");
  const byRef = new Map<string, string>();
  for (const c of cards) { byRef.set(c.id, c.id); if (c.key) byRef.set(c.key, c.id); }
  const openIds = new Set(open.map((c) => c.id));
  const rev = new Map<string, string[]>();
  for (const c of open) for (const d of c.depends_on ?? []) {
    const id = byRef.get(d); if (!id || !openIds.has(id) || id === c.id) continue;
    (rev.get(id) ?? rev.set(id, []).get(id)!).push(c.id);
  }
  const out = new Map<string, number>();
  for (const c of open) {
    const seen = new Set<string>([c.id]); const q = [...(rev.get(c.id) ?? [])];
    while (q.length) { const x = q.pop()!; if (seen.has(x)) continue; seen.add(x); q.push(...(rev.get(x) ?? [])); }
    out.set(c.id, seen.size - 1);
  }
  return out;
}

/** `freeAgents`: healthy agents with no card running; `startable`: ids of the cards that could start now. */
export interface CriticalOpts { min: number; freeAgents: number; startable: string[] }
/**
 * Ready or running cards that block at least `min` open cards while most free agents have nothing they may start (the
 * cards that could start besides this one leave more than half of the free agents idle); the biggest hub first.
 */
export function criticalCards<C extends CardLike>(cards: C[], o: CriticalOpts): { card: C; blocks: number }[] {
  if (o.freeAgents <= 0) return [];
  const counts = blockingCounts(cards);
  return cards.filter((c) => (c.status === "ready" || c.status === "running") && c.type !== "epic" && (counts.get(c.id) ?? 0) >= o.min)
    .filter((c) => o.freeAgents - o.startable.filter((id) => id !== c.id).length > o.freeAgents / 2)
    .map((card) => ({ card, blocks: counts.get(card.id) ?? 0 })).sort((x, y) => y.blocks - x.blocks);
}

export interface SpeedOpts { now: number; usage?: { session_id?: string; model: string; created_at: number }[]; records?: AgentRecords; kind?: string; mainModel?: string; windowMs?: number }

/**
 * How long the agent takes to answer now, in ms (lower is faster): the median gap between consecutive requests of one
 * session on its model in the last 30 minutes (at least 3 gaps), else the probe time, else 60 s. Infinity while cooling.
 */
export function agentSpeedMs(a: SwarmAgent, o: SpeedOpts): number {
  const x = a as any;
  if ((x.coolUntil ?? 0) > o.now) return Infinity;
  const model = a.def?.model?.name ?? o.mainModel;
  const since = o.now - (o.windowMs ?? 30 * 60_000);
  const bySession = new Map<string, number[]>();
  for (const u of o.usage ?? []) if (u.model === model && u.created_at >= since && u.created_at <= o.now) (bySession.get(u.session_id ?? "") ?? bySession.set(u.session_id ?? "", []).get(u.session_id ?? "")!).push(u.created_at);
  const gaps: number[] = [];
  for (const ts of bySession.values()) { ts.sort((p, q) => p - q); for (let i = 1; i < ts.length; i++) { const g = ts[i] - ts[i - 1]; if (g > 0 && g < 10 * 60_000) gaps.push(g); } }
  gaps.sort((p, q) => p - q);
  let ms = gaps.length >= 3 ? gaps[Math.floor(gaps.length / 2)] : Number(x.probeMs) > 0 ? Number(x.probeMs) : 60_000;
  // throttled in the last COOL_MS after its cool-down ended: it may refuse again soon
  if ((x.coolUntil ?? 0) > o.now - COOL_MS) ms *= 2;
  return ms * (1 + (a.fails ?? 0));
}

/** Healthy agents for a critical card, fastest first. The record on the card's kind breaks near-ties, strengths exact ones. */
export function fastestAgents(agents: SwarmAgent[], o: SpeedOpts): { agent: SwarmAgent; ms: number; score: number }[] {
  const kind = o.kind ?? "general";
  const fits = (a: SwarmAgent) => a.strengths.includes(kind) ? 1 : a.strengths.includes("general") ? 0.5 : 0;
  return agents.filter((a) => a.healthy).map((agent) => {
    const ms = agentSpeedMs(agent, o);
    return { agent, ms, score: ms / (0.5 + (o.records ? successRate(o.records, agent.name, kind) : 0.5)) - fits(agent) };
  }).filter((x) => Number.isFinite(x.ms)).sort((p, q) => p.score - q.score);
}

export interface RaceDeps {
  now(): number;
  /** run one attempt of the card on `agent` in `cwd`; resolves when the session ends */
  runAttempt(c: Card, agent: string, cwd: string, onSession: (sid: string) => void): Promise<{ sessionId: string; final: string }>;
  /** the card's check in `cwd` */
  check(c: Card, cwd: string): Promise<{ ok: boolean; out: string }>;
  /** stop a session (the race copy that lost) */
  interrupt(sid: string): void;
  /** stop the card's running board attempt without counting it; resolves once the worker has let go of the card */
  stopAttempt(c: Card): Promise<boolean>;
  createWorktree(base: string, name: string): Promise<Worktree>;
  removeWorktree(w: Pick<Worktree, "root" | "path" | "branch">): Promise<void>;
}

interface Race { card: string; key: string; agent: string; from: string; wt: Worktree; sid?: string; done: Promise<void>; aborted: boolean }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Manager's critical-path watcher: one per swarm run. */
export class CriticalPath {
  readonly races = new Map<string, Race>();
  /** cards raced or reassigned this run (once per card) */
  private handled = new Set<string>();
  /** cards whose next finish the run loop must not count: the attempt was stopped by us, or we credited the winner */
  private skip = new Map<string, number>();
  private announced = new Set<string>();
  private lastTool = new Map<string, number>();
  private resolving = new Set<string>();
  readonly deps: RaceDeps;

  constructor(private rt: Runtime, private mgr: SwarmManager, private out: (l: string) => void = () => {}, deps: Partial<RaceDeps> = {}) {
    this.deps = { ...defaultDeps(rt), ...deps };
  }

  private get kc(): any { return (this.rt.cfg.data as any).kanban ?? {}; }
  get min(): number { return Number(this.kc.swarm_critical_min ?? 5); }
  get raceMs(): number { return Number(this.kc.swarm_race_minutes ?? 20) * 60_000; }
  get mode(): "race" | "reassign" | "off" { const m = this.kc.swarm_race; return m === false || m === "off" ? "off" : m === "reassign" ? "reassign" : "race"; }

  /** Agents with a race copy in hand. */
  racing(name: string): number { let n = 0; for (const r of this.races.values()) if (r.agent === name) n++; return n; }
  busy(): boolean { return this.races.size > 0 || this.resolving.size > 0; }

  /** The run loop saw this card leave "running": true when that finish must not be counted (we stopped or credited it). */
  consume(id: string): boolean {
    if (this.resolving.has(id)) return true;
    const until = this.skip.get(id); if (until === undefined) return false;
    this.skip.delete(id);
    return Date.now() <= until;
  }

  /** Tool events: progress of the card whose session made them; race sessions also go to the timeline. */
  noteEvent(ev: any): void {
    if (ev?.type !== "tool_start" || !ev.sessionId) return;
    this.lastTool.set(ev.sessionId, this.deps.now());
    for (const r of this.races.values()) if (r.sid === ev.sessionId) {
      const a = ev.args ?? {}; const what = String(a.path ?? a.file ?? a.command ?? a.query ?? a.url ?? "").slice(0, 120);
      this.mgr.event("tool", { card: r.key, agent: r.agent, tool: ev.name, what, race: true });
    }
  }

  private cooling(a: SwarmAgent): boolean { return ((a as any).coolUntil ?? 0) > this.deps.now(); }

  /** Healthy agents with no card running, not cooling, not racing; `strict`: also no startable card waiting for them. */
  freeAgents(strict = false): SwarmAgent[] {
    const K = this.rt.kanban;
    const startable = new Set(strict ? K.ready().map((c) => c.id) : []);
    const holds = new Set(K.list().filter((c) => c.assignee && c.type !== "epic" && (c.status === "running" || (c.status === "ready" && startable.has(c.id)))).map((c) => c.assignee!));
    return this.mgr.agents.filter((a) => a.healthy && !this.cooling(a) && !holds.has(a.name) && !this.racing(a.name));
  }

  /** Critical cards on the board now, the biggest hub first. */
  critical(): { card: Card; blocks: number }[] {
    const K = this.rt.kanban;
    return criticalCards(K.list(), { min: this.min, freeAgents: this.freeAgents().length, startable: K.ready().map((c) => c.id) });
  }

  speedOpts(kind: string): SpeedOpts {
    const now = this.deps.now();
    let usage: SpeedOpts["usage"] = [];
    try { usage = (this.rt as any).db.usageSince(now - 30 * 60_000); } catch { /* no usage table */ }
    return { now, usage, records: this.mgr.records, kind, mainModel: (this.rt.cfg.data as any).model?.name };
  }

  /** The fastest of `candidates` for card `c`, logged once per card and agent as a critical decision. */
  pick(c: Card, blocks: number, candidates: SwarmAgent[]): SwarmAgent | undefined {
    const ranked = fastestAgents(candidates, this.speedOpts(kindOf(c)));
    const best = ranked[0]?.agent;
    if (best && !this.announced.has(`${c.id}:${best.name}`)) {
      this.announced.add(`${c.id}:${best.name}`);
      this.mgr.event("critical", { card: c.key, blocks, agent: best.name, from: c.assignee ?? null, ms: Math.round(ranked[0].ms), ranking: ranked.map((r) => `${r.agent.name}:${Math.round(r.ms)}`) });
      this.out(`swarm: critical card ${c.key} blocks ${blocks} open card(s) → fastest healthy agent ${best.name} (~${Math.round(ranked[0].ms / 1000)} s a request)`);
    }
    return best;
  }

  /** When the card's attempt last showed progress: a tool call or model usage of its session, else its start. */
  lastProgress(c: Card): number {
    const started = [...(c.history ?? [])].reverse().find((h) => h.to === "running")?.at ?? 0;
    let last = started;
    if (c.session_id) {
      last = Math.max(last, this.lastTool.get(c.session_id) ?? 0);
      try { for (const u of (this.rt as any).db.usageSince(started, c.session_id) as { created_at: number }[]) last = Math.max(last, u.created_at); } catch { /* no usage table */ }
    }
    return last;
  }

  /** One run-loop step: race or reassign critical cards that made no progress; end races whose card finished. */
  async tick(): Promise<void> {
    const K = this.rt.kanban;
    // the original finished (or the card was closed) while a race copy runs: the race copy lost
    for (const r of [...this.races.values()]) {
      const c = K.get(r.card);
      if (!r.aborted && (!c || c.status === "done" || c.status === "review") && !this.resolving.has(r.card)) {
        r.aborted = true;
        if (r.sid) this.deps.interrupt(r.sid);
        this.mgr.event("race-lost", { card: r.key, agent: r.agent, winner: c?.assignee ?? null, why: "the first attempt finished first" });
        this.out(`swarm: race on ${r.key}: ${c?.assignee ?? "the first attempt"} finished first; stopping ${r.agent}'s copy`);
      }
    }
    if (this.mode === "off") return;
    const now = this.deps.now();
    for (const { card: c, blocks } of this.critical()) {
      if (c.status !== "running" || this.handled.has(c.id) || this.races.has(c.id) || this.resolving.has(c.id)) continue;
      if (now - this.lastProgress(c) < this.raceMs) continue;
      const free = this.freeAgents(true).filter((a) => a.name !== c.assignee);
      if (!free.length) continue;
      const to = this.pick(c, blocks, free); if (!to) continue;
      this.handled.add(c.id);
      const mins = Math.round((now - this.lastProgress(c)) / 60_000);
      const raceable = this.mode === "race" && !!c.test_cmd && !!(K as any).cfg?.worktrees;
      if (raceable) await this.startRace(c, to, blocks, mins);
      else await this.reassign(c, to, blocks, mins, this.mode === "race" ? (!c.test_cmd ? "the card has no check to pick a winner" : "the board builds without worktrees") : "kanban.swarm_race is reassign");
    }
  }

  /** Stop the slow attempt cleanly and hand the card to `to` (it continues in the same worktree). */
  async reassign(c: Card, to: SwarmAgent, blocks: number, mins: number, why: string): Promise<void> {
    const K = this.rt.kanban, from = c.assignee ?? "local";
    this.resolving.add(c.id);
    try {
      K.update(c.id, { retry_after: Date.now() + 60 * 60_000 } as any, { by: "manager", reason: "critical card: stopping the slow attempt" });
      const stopped = await this.deps.stopAttempt(c);
      if (!stopped) { this.out(`swarm: could not stop ${from}'s attempt on ${c.key}; left running`); return; }
      this.skip.set(c.id, Date.now() + 5 * 60_000);
      K.update(c.id, { assignee: to.name, retry_after: 0 } as any, { by: "manager", reason: `critical card → ${to.name}` });
      K.comment(c.id, `Swarm critical path: ${blocks} open card(s) wait on this card, and ${from}'s attempt made no progress for ${mins} min (no tool call, no model answer). The Manager stopped that attempt (not counted) and gave the card to ${to.name}, the fastest healthy agent now (${why}, so no parallel race). Continue from the commits and notes on this card.`, "system");
      this.mgr.event("reassign", { card: c.key, agent: to.name, from, blocks, idleMinutes: mins, why });
      this.out(`swarm: critical card ${c.key} (blocks ${blocks}) stalled ${mins} min on ${from} → reassigned to ${to.name} (${why})`);
    } finally { this.resolving.delete(c.id); }
  }

  /** Start a second copy of the card on `to` in its own worktree; resolves once it is running. */
  async startRace(c: Card, to: SwarmAgent, blocks: number, mins: number): Promise<Race | undefined> {
    const K = this.rt.kanban;
    let wt: Worktree;
    try { wt = await this.deps.createWorktree((K as any).projectDirOf(c), `${c.key ?? c.id}-race-${to.name}`); }
    catch (e) { this.out(`swarm: race worktree for ${c.key} not created (${(e as Error).message.split("\n")[0]}); reassigning instead`); this.handled.delete(c.id); await this.reassign(c, to, blocks, mins, "no race worktree"); return; }
    const race: Race = { card: c.id, key: c.key ?? c.id, agent: to.name, from: c.assignee ?? "local", wt, done: Promise.resolve(), aborted: false };
    this.races.set(c.id, race);
    this.mgr.racing.set(to.name, race.key);
    K.comment(c.id, `Swarm critical path: ${blocks} open card(s) wait on this card and ${race.from}'s attempt made no progress for ${mins} min. ${to.name} races it in worktree ${wt.path} (branch ${wt.branch}); the first copy whose check passes is kept, the other is stopped and removed.`, "system");
    this.mgr.event("race", { card: race.key, agent: to.name, from: race.from, blocks, idleMinutes: mins, worktree: wt.path, branch: wt.branch });
    this.out(`swarm: race! critical card ${race.key} (blocks ${blocks}) stalled ${mins} min on ${race.from}; ${to.name} works a second copy in ${wt.branch}`);
    race.done = (async () => {
      try {
        await this.deps.runAttempt(c, to.name, wt.cwd, (sid) => { race.sid = sid; this.lastTool.set(sid, this.deps.now()); });
        if (race.aborted) return;
        const chk = await this.deps.check(this.rt.kanban.get(c.id) ?? c, wt.cwd);
        if (!chk.ok) { this.mgr.event("race-lost", { card: race.key, agent: to.name, why: "its check failed" }); this.out(`swarm: race on ${race.key}: ${to.name}'s copy did not pass the check; the first attempt continues`); return; }
        await this.win(race);
      } catch (e) {
        this.mgr.event("race-lost", { card: race.key, agent: to.name, why: `error: ${(e as Error).message.slice(0, 200)}` });
      } finally {
        const cur = this.rt.kanban.get(c.id);
        // the race worktree is the card's own now (it won): the board merges and removes it
        if (cur?.worktree?.path !== wt.path) await this.deps.removeWorktree(wt).catch(() => undefined);
        this.races.delete(c.id);
        if (this.mgr.racing.get(to.name) === race.key) this.mgr.racing.delete(to.name);
      }
    })();
    return race;
  }

  /** The race copy passed its check: stop the first attempt, move the card to the race worktree, complete and merge it. */
  private async win(r: Race): Promise<void> {
    const K = this.rt.kanban;
    this.resolving.add(r.card);
    try {
      let c = K.get(r.card)!;
      if (c.status === "done" || c.status === "review") { this.mgr.event("race-lost", { card: r.key, agent: r.agent, why: "the first attempt finished first" }); return; }
      // no worker may start the card while it changes hands
      K.update(c.id, { retry_after: Date.now() + 60 * 60_000 } as any, { by: "manager", reason: `race: ${r.agent}'s copy passed its check` });
      if (!(await this.deps.stopAttempt(c))) { this.mgr.event("race-lost", { card: r.key, agent: r.agent, why: "the first attempt could not be stopped" }); K.update(c.id, { retry_after: 0 } as any, { by: "manager" }); return; }
      c = K.get(r.card)!;
      if (c.status === "done" || c.status === "review") { this.mgr.event("race-lost", { card: r.key, agent: r.agent, why: "the first attempt finished first" }); return; }
      const old = c.worktree;
      K.update(c.id, { worktree: { path: r.wt.path, branch: r.wt.branch, root: r.wt.root, base: r.wt.base, cwd: r.wt.cwd }, assignee: r.agent, ...(r.sid ? { session_id: r.sid } : {}) }, { by: "manager", reason: `race won by ${r.agent}` });
      if (old && old.path !== r.wt.path) await this.deps.removeWorktree(old).catch((e) => this.out(`swarm: could not remove ${old.path}: ${(e as Error).message.split("\n")[0]}`));
      K.comment(c.id, `Race won by ${r.agent}: its copy passed the check first. ${r.from}'s attempt was stopped (not counted)${old ? `; its worktree ${old.path} and branch ${old.branch} were removed` : ""}. The card is checked and merged from ${r.wt.branch}.`, "system");
      const v = await K.complete(c.id, "manager");
      K.update(c.id, { retry_after: 0 } as any, { by: "manager" });
      if (v.passed) {
        if (K.get(c.id)?.worktree) await K.mergeCardWorktree(c.id).catch(() => undefined);
        this.skip.set(c.id, Date.now() + 5 * 60_000);
        this.mgr.noteResult(K.get(c.id)!, true, false);
        this.mgr.event("race-won", { card: r.key, agent: r.agent, loser: r.from, status: K.get(c.id)?.status });
        this.out(`swarm: race on ${r.key} won by ${r.agent} (${r.from}'s attempt stopped) → ${K.get(c.id)?.status}`);
      } else {
        this.mgr.event("race-lost", { card: r.key, agent: r.agent, why: `the board's check refused it: ${v.detail.slice(0, 200)}` });
        this.out(`swarm: race on ${r.key}: ${r.agent}'s copy passed its own check but not the board's (${v.detail.slice(0, 120)}); the card continues in its worktree`);
      }
    } finally { this.resolving.delete(r.card); }
  }

  /** End of the run: stop the race copies and remove their worktrees. */
  async stop(): Promise<void> {
    for (const r of this.races.values()) { r.aborted = true; if (r.sid) this.deps.interrupt(r.sid); }
    await Promise.all([...this.races.values()].map((r) => r.done.catch(() => undefined)));
  }
}

function defaultDeps(rt: Runtime): RaceDeps {
  const K = () => rt.kanban as any;
  return {
    now: () => Date.now(),
    async runAttempt(c, agent, cwd, onSession) {
      const kc = K().cfg ?? {};
      let prompt: string;
      try { prompt = K().buildPrompt({ ...c, worktree: { ...(c.worktree ?? {}), cwd, path: cwd } }); }
      catch { prompt = `Kanban card ${c.key ?? c.id}: ${c.title}\n\n${c.body ?? ""}${c.test_cmd ? `\n\nDefinition of done: \`${c.test_cmd}\` must exit 0.` : ""}`; }
      prompt = `RACE COPY: another agent is stuck on this card and many cards wait on it. You work a separate copy in your own git worktree (${cwd}); the first copy whose check passes is kept. Work only in this folder.\n\n${prompt}`;
      const tools = kc.worker_web === false ? { tools: rt.tools.active(rt).filter((t: any) => t.toolset !== "web" && t.toolset !== "browser").map((t: any) => t.name) } : {};
      const r = await rt.runHeadless({
        prompt, source: "kanban", title: `kanban race: ${c.key ?? ""} ${c.title}`.trim(), goal: `${c.title}\n${c.body ?? ""}`, cwd,
        onSession: (sid) => { onSession(sid); try { rt.applyAgent(sid, agent); } catch { /* agent config gone */ } },
        ...(c.test_cmd ? { check: async () => { const k = await runCheck(c, cwd); return { done: k.ok, reason: k.ok ? "check passes" : k.out.slice(-800) }; } } : {}),
        approvalMode: (rt.cfg.data as any).cron?.approval_mode, maxMinutes: Number(kc.attempt_minutes ?? 180),
        meta: { stall_minutes: Number(kc.stall_minutes ?? 45), ...(c.files?.length ? { card_files: c.files } : {}) }, ...tools,
      });
      return { sessionId: r.sessionId, final: r.final };
    },
    check: (c, cwd) => runCheck(c, cwd),
    interrupt: (sid) => { rt.interrupt(sid, true); },
    async stopAttempt(c) {
      const k = K();
      if (!k.active?.has?.(c.id)) return true;
      k.stopped?.add?.(c.id);
      const sid = k.get(c.id)?.session_id ?? c.session_id;
      if (sid) rt.interrupt(sid, true);
      const t0 = Date.now();
      while (k.active.has(c.id) && Date.now() - t0 < 5 * 60_000) await sleep(1000);
      k.stopped?.delete?.(c.id);
      return !k.active.has(c.id);
    },
    createWorktree: async (base, name) => {
      const w = await createWorktree(base, name, "kanban-race/");
      return w;
    },
    removeWorktree: (w) => removeWorktree(w, { deleteBranch: true, force: true }),
  };
}

async function runCheck(c: Card, cwd: string): Promise<{ ok: boolean; out: string }> {
  if (!c.test_cmd || !existsSync(cwd)) return { ok: false, out: "no check" };
  const { checkPath } = await import("./board.js");
  return new Promise((res) => execFile("/bin/sh", ["-c", c.test_cmd!], { cwd, timeout: Number((c as any).test_timeout_s ?? 600) * 1000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PATH: checkPath(cwd) } },
    (err, stdout, stderr) => res({ ok: !err, out: `${stdout ?? ""}${stderr ?? ""}`.slice(-4000) })));
}
