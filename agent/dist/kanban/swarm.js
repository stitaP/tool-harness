/**
 * Agent swarm for a kanban board: several models (config `agents:` with a `swarm:` block, each with its own model, key and
 * strengths) work the board at the same time, at most kanban.workers cards at once and never more than 30.
 *
 * The Manager decides who builds what. Each ready card gets a kind from its text (ui, backend, ml, tests, docs, research,
 * general); the card goes to a healthy agent with that strength and the fewest cards in hand. An agent whose endpoint does
 * not answer the health probe, or whose cards keep failing on model errors, is benched and its waiting cards go to others.
 * Every assignment, start, finish and failure is written to <project>/.stitap/swarm.jsonl (the swarm timeline: the
 * dashboard and the videos read it).
 */
import { discoverContextLimit } from "../providers/context-limit.js";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { wikiDir } from "./wiki.js";
import { globalIndexPath, loadIndex } from "./capabilities.js";
import { execFileSync, spawn } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, hostname } from "node:os";
import { CriticalPath } from "./critical-path.js";
const KINDS = [
    ["tests", /\b(e2e|end[- ]to[- ]end|test suite|integration test|journey|regression|qa)\b/i],
    ["ml", /\b(regression|classifier|random forest|decision tree|machine learning|ml\b|model training|forecast|predict|clustering|neural|statistic)/i],
    ["ui", /\b(screen|page|ui\b|ux|app\b|dashboard|chart|graph|3d|canvas|editor|wysiwyg|mobile|layout|css|html|fractal|mind ?map|video|tutorial|header|footer|component|markup|icon|form|font|style|theme|homepage)s?\b/i],
    ["docs", /\b(docs?|documentation|markdown|readme|guide|docusaurus|openapi|spec)\b/i],
    ["research", /\b(research|compare|evaluate|investigate|benchmark|survey)\b/i],
    ["backend", /\b(api|server|route|database|driver|sql|queue|auth|authentication|login|sync|protocol|bluetooth|gps|service|module|storage|engine|order|orders|payment|data|states)\b/i],
];
export function kindOf(c) {
    const t = `${c.title} ${c.summary ?? ""}`;
    for (const [k, re] of KINDS)
        if (re.test(t))
            return k;
    return "general";
}
function toSwarmAgent(name, def) {
    return { name, def, strengths: def.swarm?.strengths ?? ["general"], max: def.swarm?.max_parallel ?? 2, healthy: true, fails: 0 };
}
/** All configured swarm agents (enabled and disabled), with key presence status (never secret values). */
export function allSwarmAgentDefs(rt) {
    return Object.entries(rt.cfg.data.agents ?? {}).filter(([, d]) => !!d.swarm).map(([name, def]) => {
        const apiKeyEnv = def.model?.api_key_env;
        return {
            name,
            enabled: def.swarm?.enabled !== false,
            strengths: def.swarm?.strengths ?? ["general"],
            max_parallel: def.swarm?.max_parallel ?? 2,
            manager: !!def.swarm?.manager,
            model: def.model?.name ?? rt.cfg.data.model.name,
            base_url: def.model?.base_url ?? rt.cfg.data.model.base_url,
            ...(apiKeyEnv ? { api_key_env: apiKeyEnv } : {}),
            has_key: apiKeyEnv ? !!rt.cfg.secret(apiKeyEnv) : true,
        };
    });
}
export function swarmAgents(rt) {
    return Object.entries(rt.cfg.data.agents ?? {}).filter(([, d]) => d.swarm && d.swarm.enabled !== false)
        .map(([name, def]) => toSwarmAgent(name, def));
}
async function probeOnce(rt, def, opts) {
    const t = Date.now();
    let status = 0, ok = false, reply, error;
    const base = (def.model?.base_url ?? rt.cfg.data.model.base_url).replace(/\/+$/, "");
    const model = def.model?.name ?? rt.cfg.data.model.name;
    for (let attempt = 0; attempt <= opts.retries; attempt++) {
        status = 0;
        ok = false;
        reply = undefined;
        error = undefined;
        const tAttempt = Date.now();
        rt.telemetry?.startOutcall(model, base);
        try {
            const key = def.model?.api_key_env ? rt.cfg.secret(def.model.api_key_env) : undefined;
            const r = await fetch(`${base}/chat/completions`, {
                method: "POST",
                headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
                signal: AbortSignal.timeout(opts.ms),
                body: JSON.stringify({ model, max_tokens: opts.maxTokens, stream: false, messages: [{ role: "user", content: opts.prompt }], ...(def.model?.extra_body ?? {}) }),
            });
            status = r.status;
            ok = r.ok;
            const raw = await r.text().catch(() => "");
            if (ok) {
                let inputTokens = 0, outputTokens = 0;
                try {
                    const j = JSON.parse(raw);
                    const content = j?.choices?.[0]?.message?.content ?? j?.choices?.[0]?.text ?? "";
                    reply = String(content).trim().slice(0, 300);
                    inputTokens = j?.usage?.prompt_tokens ?? 0;
                    outputTokens = j?.usage?.completion_tokens ?? 0;
                }
                catch {
                    reply = raw.trim().slice(0, 300);
                }
                rt.telemetry?.finishOutcall({ model, baseUrl: base, ok: true, status, ms: Date.now() - tAttempt, inputTokens, outputTokens });
            }
            else {
                error = raw.trim().slice(0, 300) || `HTTP ${status}`;
                rt.telemetry?.finishOutcall({ model, baseUrl: base, ok: false, status, rateLimited: status === 429, error, ms: Date.now() - tAttempt });
            }
        }
        catch (e) {
            ok = false;
            status = -1;
            error = e?.name === "TimeoutError" ? `timed out after ${Math.round(opts.ms / 1000)}s` : (e?.message ?? "request failed");
            rt.telemetry?.finishOutcall({ model, baseUrl: base, ok: false, status, error, ms: Date.now() - tAttempt });
        }
        if (ok || attempt === opts.retries || !(status === 429 || status >= 500))
            break;
        await new Promise((r) => setTimeout(r, [8_000, 25_000][attempt] ?? 25_000));
    }
    return { ok, status, ms: Date.now() - t, ...(reply !== undefined ? { reply } : {}), ...(error !== undefined ? { error } : {}) };
}
/**
 * One short request per agent; an agent that does not answer within `ms` is benched (it is checked again later, see
 * runSwarm). A rate limit (429) or server error is retried twice with a pause: a shared key that is briefly over its
 * limit benched the two best agents for a whole run (GridSight, 2026-11-28).
 */
export async function probeAgents(rt, agents, ms = 90_000) {
    await Promise.all(agents.map(async (a) => {
        const r = await probeOnce(rt, a.def, { ms, prompt: "Reply OK.", retries: 2, maxTokens: 16 });
        a.healthy = r.ok;
        a.probeStatus = r.status;
        if (!a.healthy) {
            a.fails++;
            a.benchedFor ??= "probe";
        }
        else if (a.benchedFor === "probe" || a.benchedFor === "model")
            a.benchedFor = undefined;
        a.probeMs = r.ms;
        // context_window: auto — learn the agent's real window now, so its cards are planned for it (one cached probe per model)
        const mc = { ...rt.cfg.data.model, ...(a.def.model ?? {}) };
        if (a.healthy && mc.context_window === "auto" && mc.base_url) {
            const key = mc.api_key ?? (mc.api_key_env ? rt.cfg.secret(mc.api_key_env) : rt.cfg.secret(rt.cfg.data.model.api_key_env));
            const found = await discoverContextLimit({ baseUrl: mc.base_url, model: mc.name, apiKey: key }).catch(() => 0);
            const budget = Number(mc.context_budget ?? 0) || 0;
            a.contextWindow = found ? (budget ? Math.min(found, budget) : found) : 0;
            a.contextFound = found;
        }
    }));
}
/** Interactive probe/test for configured swarm agents (including disabled ones) with response text and latency. */
export async function testSwarmAgents(rt, opts = {}) {
    const infos = allSwarmAgentDefs(rt);
    const picked = opts.only?.length ? infos.filter((i) => opts.only.includes(i.name)) : infos;
    if (opts.only?.length) {
        for (const n of opts.only)
            if (!infos.some((i) => i.name === n))
                throw new Error(`no swarm agent named "${n}" (have: ${infos.map((i) => i.name).join(", ") || "none"})`);
    }
    const prompt = (opts.prompt ?? "").trim() || "Reply OK.";
    const ms = Math.max(2000, Math.min(120_000, opts.timeoutMs ?? 20_000));
    return Promise.all(picked.map(async (info) => {
        const def = (rt.cfg.data.agents ?? {})[info.name];
        const r = await probeOnce(rt, def, { ms, prompt, retries: 0, maxTokens: 64 });
        return { ...info, healthy: r.ok, status: r.status, ms: r.ms, ...(r.reply !== undefined ? { reply: r.reply } : {}), ...(r.error !== undefined ? { error: r.error } : {}), at: Date.now() };
    }));
}
export const swarmWikiDir = (rt) => wikiDir(globalIndexPath(rt.home, rt.cfg.data.capabilities?.global_path));
export function loadRecords(rt) { try {
    return JSON.parse(readFileSync(join(swarmWikiDir(rt), "agents", "records.json"), "utf8"));
}
catch {
    return {};
} }
/** Smoothed success rate of an agent on a kind of card (0.5 when it has no record yet). */
export const successRate = (r, agent, kind) => { const x = r[agent]?.[kind]; return x ? (x.done + 1) / (x.done + x.failed + 2) : 0.5; };
export class SwarmManager {
    rt;
    agents;
    project;
    log;
    records;
    started = new Map();
    /** agents working a race copy of a critical card (agent → card key): they take no other card meanwhile (critical-path.ts) */
    racing = new Map();
    /** the critical-path watcher of this run (critical-path.ts); without it assign() has no critical cards */
    critical;
    constructor(rt, agents, project) {
        this.rt = rt;
        this.agents = agents;
        this.project = project;
        const dir = join(project, ".stitap");
        if (!existsSync(dir))
            mkdirSync(dir, { recursive: true });
        this.log = join(dir, "swarm.jsonl");
        this.records = loadRecords(rt);
        // what each agent finished and failed on this project so far (earlier runs of the same build count too)
        const since = Date.parse(String(rt.cfg.data.kanban?.swarm_history_since ?? "")) || 0;
        try {
            for (const l of readFileSync(this.log, "utf8").split("\n")) {
                if (!l)
                    continue;
                let e;
                try {
                    e = JSON.parse(l);
                }
                catch {
                    continue;
                }
                const a = this.agents.find((x) => x.name === e.agent);
                if (!a)
                    continue;
                if (e.type === "done")
                    a.done = (a.done ?? 0) + 1;
                // only failures recorded as the agent's own (cause: "agent"): before 2026-11-29 rate limits were logged with
                // modelError false, and that history benched agents that had only been throttled (GridSight restart)
                // kanban.swarm_history_since: failures before it do not count toward benching (laguna was benched on 2026-12-07 for
                // two November failures, one caused by harness bugs fixed that morning: GridSight US0021)
                if (e.type === "failed" && e.cause === "agent" && !(since && Date.parse(e.at) < since))
                    a.failed = (a.failed ?? 0) + 1;
            }
        }
        catch { /* first run */ }
        // cards the agent finished on this board before the swarm ran (kanban run, an earlier tool): the swarm log alone made
        // Mistral look like a non-finisher on DineFlow, where it had finished most cards, and benched it (2026-12-06)
        try {
            const doneBy = new Map();
            for (const c of rt.kanban.listAll?.("done") ?? [])
                if (c.assignee)
                    doneBy.set(c.assignee, (doneBy.get(c.assignee) ?? 0) + 1);
            for (const a of this.agents)
                a.done = Math.max(a.done ?? 0, doneBy.get(a.name) ?? 0);
        }
        catch { /* no board */ }
    }
    /**
     * An agent that has finished nothing on this project and failed at least `limit` cards is benched for the run, as long as
     * another healthy agent is left; its waiting cards go to agents that finish (GridSight, 2026-11-28: MiniMax and Laguna
     * made 465 tool calls and finished no card, while Mistral and Nemotron finished six).
     */
    /** cards this agent finished on the board (any run, swarm or not) */
    doneOnBoard(name) {
        // cards with no assignee ran on the profile's main model: they count for the agent that uses that model (on DineFlow
        // the nvidia agent is the main model, mistral, and had finished 114 cards that way)
        const a = this.agents.find((x) => x.name === name);
        const main = this.rt.cfg.data.model?.name;
        const isMain = !!a && !!main && (a.def?.model?.name ?? main) === main;
        try {
            return this.rt.kanban.listAll("done").filter((c) => c.assignee === name || (isMain && (!c.assignee || c.assignee === "local"))).length;
        }
        catch (e) {
            this.event("note", { what: "doneOnBoard failed", error: String(e?.message ?? e).slice(0, 200) });
            return 0;
        }
    }
    benchNonFinishers(limit = Number(this.rt.cfg.data.kanban.swarm_bench_after ?? 2)) {
        const out = [];
        for (const a of this.agents) {
            if (!a.healthy || (a.done ?? 0) > 0 || this.doneOnBoard(a.name) > 0 || (a.failed ?? 0) < limit)
                continue;
            if (this.agents.filter((x) => x.healthy && x !== a).length < 1)
                break;
            a.healthy = false;
            a.benchedFor = "skill";
            out.push(a.name);
            this.event("bench", { agent: a.name, reason: `no card finished on this project and ${a.failed} failed` });
        }
        return out;
    }
    /**
     * A blocked card gets one second chance: it moves to the healthy agent that finishes the most (this project first, then
     * its record across apps), with fresh attempts. A card is rescued once; after that it waits for a person.
     */
    rescueBlocked() {
        const K = this.rt.kanban, out = [];
        const healthy = this.agents.filter((a) => a.healthy);
        if (!healthy.length)
            return out;
        const strength = (a) => (a.done ?? 0) + 1 / (1 + (a.failed ?? 0)) + Object.values(this.records[a.name] ?? {}).reduce((n, x) => n + x.done / (x.done + x.failed + 1), 0) / 10;
        const best = [...healthy].sort((x, y) => strength(y) - strength(x))[0];
        for (const c of K.list("blocked").filter((x) => x.type !== "epic")) {
            // blocked only because the model API could not be reached or refused for load: not the card's fault, queue it again
            if (/rate limit|\b429\b|Too Many Requests|cannot reach model server|UND_ERR_SOCKET|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed/i.test(c.result ?? "")) {
                K.update(c.id, { status: "ready", attempts: Math.max(0, (c.attempts ?? 1) - 2), same_failures: 0 }, { by: "manager", reason: "blocked by model API errors only" });
                K.comment(c.id, "Swarm: blocked only by model API errors (unreachable or rate limited), which are not the card's fault; queued again without counting those attempts.", "system");
                out.push(`${c.key} (API errors) → ready`);
                continue;
            }
            if ((c.comments ?? []).some((k) => /^Swarm rescue:/.test(k.text)))
                continue;
            const from = c.assignee ?? "local";
            const to = best.name === from && healthy.length > 1 ? [...healthy].sort((x, y) => strength(y) - strength(x))[1] : best;
            K.update(c.id, { status: "ready", assignee: to.name, attempts: 0, same_failures: 0 }, { by: "manager", reason: `swarm rescue → ${to.name}` });
            K.comment(c.id, `Swarm rescue: blocked with ${from}; the Manager gave it to ${to.name} (finished ${to.done ?? 0} card(s) on this project) with fresh attempts. Read the comments above for what went wrong before. This happens once per card.`, "system");
            this.event("assign", { card: c.key, kind: kindOf(c), agent: to.name, from, rescue: true });
            out.push(`${c.key} → ${to.name}`);
        }
        return out;
    }
    event(type, data) {
        if (type === "start" && data.card)
            this.started.set(String(data.card), Date.now());
        try {
            appendFileSync(this.log, JSON.stringify({ at: new Date().toISOString(), type, ...data }) + "\n");
        }
        catch { /* best effort */ }
    }
    /**
     * Give each ready card to an agent. An agent keeps a waiting card only while it has room to start it; otherwise the card
     * goes to the best agent with room. Strengths and track records are preferences, never a reason to leave an agent idle
     * (PrakritTattva fix, 2026-11-28: every card went to the one agent with "general" strength while the other did nothing).
     */
    assign() {
        const K = this.rt.kanban;
        const all = this.agents.filter((a) => a.healthy);
        if (!all.length)
            return 0;
        // agents cooling down after a rate limit take no cards while another agent answers (GridSight, 2026-11-29: the
        // rebalancer moved Mistral's card to Nemotron, which had more free slots but answered every card with 429)
        const now = Date.now(), cooling = (a) => (a.coolUntil ?? 0) > now;
        const healthy = all.some((a) => !cooling(a)) ? all.filter((a) => !cooling(a)) : all;
        // only cards that can start now count as an agent's queue: cards waiting on unfinished dependencies made idle agents look
        // full while every startable card sat with one busy agent (GridSight: 4 startable cards on Mistral, Nemotron idle)
        const startable = new Set(K.ready().map((c) => c.id));
        const running = {}, waiting = {};
        for (const c of K.list())
            if (c.assignee && c.type !== "epic") {
                if (c.status === "running")
                    running[c.assignee] = (running[c.assignee] ?? 0) + 1;
                else if (c.status === "ready" && startable.has(c.id))
                    waiting[c.assignee] = (waiting[c.assignee] ?? 0) + 1;
            }
        // an agent working a race copy (critical-path.ts) has that much less room
        const room = (a) => a.max - (running[a.name] ?? 0) - (waiting[a.name] ?? 0) - (this.racing.has(a.name) ? 1 : 0);
        // critical cards (hubs most open cards wait on, while free agents idle) and how many cards each blocks
        const hubs = new Map((this.critical?.critical() ?? []).filter((x) => x.card.status === "ready").map((x) => [x.card.id, x.blocks]));
        let n = 0;
        // a fixed order (priority, then card number) so the same board is always assigned the same way
        const num = (c) => Number((c.key ?? "").replace(/\D/g, "")) || 0;
        for (const c of K.list("ready").filter((x) => x.type !== "epic").sort((x, y) => (y.priority ?? 0) - (x.priority ?? 0) || (x.key ?? "").length - (y.key ?? "").length || num(x) - num(y))) {
            const found = this.agents.find((a) => a.name === c.assignee);
            const cur = found && healthy.includes(found) ? found : found && !found.healthy ? found : found ? { ...found, healthy: false } : undefined;
            if (cur?.healthy && !startable.has(c.id))
                continue; // not startable yet: decide when it is
            // critical path: a hub card goes to the fastest healthy agent that can start it; strengths only break ties
            // (PortalForge US0258, 2026-12-08: 46 stories waited 5 hours on a hub held by an overloaded agent)
            const hub = startable.has(c.id) ? hubs.get(c.id) : undefined;
            if (hub !== undefined && this.critical) {
                const fast = this.critical.pick(c, hub, healthy.filter((a) => a === cur ? room(a) >= 0 : room(a) > 0));
                if (fast && fast === cur)
                    continue;
                if (fast) {
                    if (cur)
                        waiting[cur.name] = (waiting[cur.name] ?? 1) - 1;
                    K.update(c.id, { assignee: fast.name }, { by: "manager", reason: `swarm: critical card (blocks ${hub}) → fastest agent ${fast.name}${cur ? ` (was ${cur.name})` : ""}` });
                    waiting[fast.name] = (waiting[fast.name] ?? 0) + 1;
                    this.event("assign", { card: c.key, kind: kindOf(c), agent: fast.name, from: c.assignee ?? null, critical: true, blocks: hub });
                    n++;
                    continue;
                }
            }
            // keep it where it is when that agent is healthy, can start it soon, and no other agent is clearly less loaded (PrakritTattva:
            // one agent kept 8 of 9 cards because it had room, while the other finished one and waited); or when nobody else has room
            const loadOf = (a) => ((running[a.name] ?? 0) + (waiting[a.name] ?? 0)) / a.max;
            const lighter = cur ? healthy.some((a) => a !== cur && room(a) > 0 && loadOf(a) < loadOf(cur) - 1 / cur.max) : false;
            if (cur?.healthy && ((room(cur) >= 0 && !lighter) || !healthy.some((a) => a !== cur && room(a) > 0)))
                continue;
            if (cur)
                waiting[cur.name] = (waiting[cur.name] ?? 1) - 1;
            const kind = kindOf(c);
            const fits = (a) => a.strengths.includes(kind) ? 1 : a.strengths.includes("general") ? 0.5 : 0;
            // free room first, then strength, then the agent's record on this kind of card (from the wiki, across earlier apps)
            const score = (a) => (room(a) > 0 ? 0 : 10) + ((running[a.name] ?? 0) + (waiting[a.name] ?? 0)) / a.max - 0.5 * fits(a) - 0.6 * successRate(this.records, a.name, kind);
            const best = [...healthy].sort((x, y) => score(x) - score(y))[0];
            if (best === cur) {
                waiting[cur.name] = (waiting[cur.name] ?? 0) + 1;
                continue;
            }
            K.update(c.id, { assignee: best.name }, { by: "manager", reason: `swarm: ${kind} card → ${best.name}${cur ? ` (was ${cur.name}, ${cur.healthy ? "busy" : "benched"})` : ""}` });
            waiting[best.name] = (waiting[best.name] ?? 0) + 1;
            this.event("assign", { card: c.key, kind, agent: best.name, from: c.assignee ?? null });
            n++;
        }
        return n;
    }
    /** An agent whose cards failed on model errors three times in a row is benched; its ready cards are reassigned. */
    noteResult(c, ok, modelError) {
        const a = this.agents.find((x) => x.name === c.assignee);
        if (!a)
            return;
        // a rate limit is not an outage: the card already waits out its back-off, and benching the agent for it ended a run
        // with its only agent benched (pixel4a-lab, 2026-11-29); outages (no answer, empty replies) still count
        if (ok)
            a.fails = 0;
        else if (modelError && !isRateLimit(c.result))
            a.fails++;
        // a throttled agent gets no new cards for a while; its waiting cards go to agents that answer
        // so does an overloaded or unreachable provider (503 "Overloaded", a stalled stream, "cannot reach"): GridSight,
        // 2026-12-07: NVIDIA answered Mistral with 503s for hours while six ready cards waited on Mistral and Minimax sat idle
        if (!ok && modelError) {
            a.coolUntil = Date.now() + COOL_MS;
            this.event("cool", { agent: a.name, until: new Date(Date.now() + COOL_MS).toISOString(), cause: isRateLimit(c.result) ? "rate limit" : "provider error" });
        }
        if (ok)
            a.done = (a.done ?? 0) + 1;
        else if (!modelError)
            a.failed = (a.failed ?? 0) + 1;
        const kind = kindOf(c), t0 = this.started.get(c.key ?? ""), minutes = t0 ? Math.round((Date.now() - t0) / 6000) / 10 : undefined;
        if (!modelError) { // a model outage is not the agent's skill
            const r = ((this.records[a.name] ??= {})[kind] ??= { done: 0, failed: 0, minutes: [] });
            if (ok) {
                r.done++;
                if (minutes !== undefined)
                    r.minutes = [...r.minutes, minutes].slice(-50);
            }
            else
                r.failed++;
        }
        this.event(ok ? "done" : "failed", { card: c.key, agent: a.name, kind, modelError, minutes, ...(ok ? {} : { cause: modelError ? "provider" : "agent" }) });
        if (a.fails >= 3 && a.healthy) {
            a.healthy = false;
            a.benchedFor = "model";
            this.event("bench", { agent: a.name, reason: "3 model errors in a row" });
        }
    }
}
/**
 * Hold the harness's background-ticker lock while the swarm runs, so a `harness serve` on the same profile (the web UI
 * with the live view) watches the board instead of also starting or re-queuing its cards.
 */
export function holdTicker(rt) {
    const me = `${hostname()}:${process.pid}`;
    const claim = () => { try {
        rt.db.setMeta("ticker_owner", { owner: me, at: Date.now() });
    }
    catch { /* closed */ } };
    claim();
    const t = setInterval(claim, 30_000);
    t.unref();
    return () => clearInterval(t);
}
function sleepOrAbort(ms, signal) {
    if (!signal)
        return new Promise((r) => setTimeout(r, ms));
    if (signal.aborted)
        return Promise.resolve();
    return new Promise((r) => {
        const onAbort = () => { clearTimeout(t); r(); };
        const t = setTimeout(() => { signal.removeEventListener("abort", onAbort); r(); }, ms);
        signal.addEventListener("abort", onAbort, { once: true });
    });
}
/** HTTP 429 / "rate limited": wait and retry, never a reason to bench. */
/** How long an agent takes no new cards after a rate limit. */
export const COOL_MS = 10 * 60_000;
export function isRateLimit(result) {
    return /rate limit|too many requests|\b429\b/i.test(result ?? "");
}
/** A card result caused by the provider, not the agent: these never count against its record or bench it. A rate limit
 *  (HTTP 429) is one: two swarms on one NVIDIA account hit it within seconds (pixel4a-lab, 2026-11-29). */
export function isModelError(result) {
    return /model server|cannot reach|empty response|authentication|rate limit|too many requests|\b429\b|server error 50[234]\b|"type":"Overloaded"|model server stopped sending/i.test(result ?? "");
}
/** The folder whose git checkout the swarm prepares: the explicit one, else the active board's project, else a card's
 *  folder, else the current directory. */
export function swarmProjectDir(K, explicit) {
    return explicit ?? K.boards.projectOf(K.boards.activeId()) ?? K.list().find((c) => c.cwd)?.cwd ?? process.cwd();
}
/** Run the active board with the swarm until it is finished, blocked, out of time or a STOP file appears. */
export async function runSwarm(rt, o = {}) {
    const K = rt.kanban;
    const out = o.log ?? ((l) => console.log(l));
    const prevPin = rt.kanban.boards.pinnedId() ?? null;
    if (o.board)
        rt.kanban.boards.pin(o.board);
    const wasManaged = rt.kanban.swarmManaged;
    if (!o.probeOnly)
        rt.kanban.swarmManaged = true; // the Manager assigns cards; the board's own allocator stands down
    try {
        // cards of this board left "running" by a stopped swarm go back in the queue (this board only)
        // a probe only asks the endpoints: it must not re-queue cards, stash files or merge anything (2026-12-05: --probe stashed 12 files)
        const back = o.probeOnly ? [] : rt.kanban.recover(rt.kanban.boards.activeId());
        if (back.length)
            (o.log ?? console.log)(`swarm: re-queued ${back.length} card(s) left running by an earlier stop: ${back.map((c) => c.key).join(", ")}`);
        const all = swarmAgents(rt);
        const agents = o.only?.length ? all.filter((a) => o.only.includes(a.name)) : all;
        if (o.only?.length)
            for (const n of o.only)
                if (!all.some((a) => a.name === n))
                    throw new Error(`no swarm agent named "${n}" (have: ${all.map((a) => a.name).join(", ")})`);
        if (!agents.length)
            throw new Error("no swarm agents: add agents.<name>.swarm in config.yaml");
        // the board's own project first: falling back to process.cwd() stashed the harness repo's uncommitted work when the
        // swarm was started from the harness checkout for a board whose project is a nested repo (pixel4a-lab, 2026-11-29)
        const project = swarmProjectDir(K, o.project);
        if (!o.probeOnly)
            try {
                ensureRepo(project, out, { stash: !!rt.kanban.cfg?.worktrees });
            }
            catch (e) {
                out(`  git check skipped: ${e.message.split("\n")[0]}`);
            }
        // cards held for review only because their worktree could not merge: try the merge again now
        for (const c of o.probeOnly ? [] : rt.kanban.list("review").filter((x) => x.worktree && (x.comments ?? []).some((k) => /^Could not merge/.test(k.text)))) {
            rt.kanban.update(c.id, { status: "done" }, { by: "system", reason: "retry the worktree merge" });
            await rt.kanban.mergeCardWorktree(c.id).catch(() => undefined);
            const after = rt.kanban.get(c.id);
            out(`  ${c.key}: worktree merge retried → ${after?.status}`);
        }
        const mgr = new SwarmManager(rt, agents, project);
        o.onManager?.(mgr); // parallel apps (parallel-apps.ts): one agent, one card across every board of the build
        // critical path: hubs go to the fastest agent and are raced when stuck (critical-path.ts, PortalForge US0258 2026-12-08)
        const crit = mgr.critical = new CriticalPath(rt, mgr, out);
        rt.cfg.data.kanban.workers = Math.min(30, o.max ?? agents.reduce((n, a) => n + a.max, 0));
        out(`swarm: ${agents.length} agents, at most ${rt.cfg.data.kanban.workers} cards at once; probing endpoints…`);
        await probeAgents(rt, agents, (o.probeS ?? 240) * 1000);
        for (const a of agents) {
            const cw = a.contextWindow, cf = a.contextFound;
            out(`  ${a.healthy ? "✓" : "✗"} ${a.name.padEnd(10)} ${a.def.model?.name ?? "(main model)"} strengths ${a.strengths.join(",")} max ${a.max} (${Math.round((a.probeMs ?? 0) / 1000)} s)${cf ? ` context ${cf.toLocaleString("en")}${cw && cw < cf ? ` (using ${cw.toLocaleString("en")})` : ""}` : ""}`);
            mgr.event("probe", { agent: a.name, healthy: a.healthy, ms: a.probeMs, model: a.def.model?.name ?? rt.cfg.data.model.name, strengths: a.strengths });
        }
        if (o.count && o.count > 0) {
            // keep the N best agents: healthy first, then the better overall record, then the faster probe
            const rec = (a) => { const r = mgr.records[a.name] ?? {}; const d = Object.values(r).reduce((n, x) => n + x.done, 0), f = Object.values(r).reduce((n, x) => n + x.failed, 0); return (d + 1) / (d + f + 2); };
            const keep = new Set([...agents].filter((a) => a.healthy).sort((x, y) => rec(y) - rec(x) || (x.probeMs ?? 0) - (y.probeMs ?? 0)).slice(0, o.count).map((a) => a.name));
            for (const a of agents)
                if (a.healthy && !keep.has(a.name)) {
                    a.healthy = false;
                    mgr.event("bench", { agent: a.name, reason: `not one of the ${o.count} agent(s) chosen for this run` });
                }
            // the card limit follows the agents kept, not every agent in the config
            rt.cfg.data.kanban.workers = Math.min(30, o.max ?? agents.filter((a) => keep.has(a.name)).reduce((n, a) => n + a.max, 0));
            out(`swarm: running ${keep.size} agent(s): ${[...keep].join(", ")}, at most ${rt.cfg.data.kanban.workers} cards at once`);
            if (keep.size < o.count)
                out(`swarm: only ${keep.size} healthy agent(s) for the ${o.count} asked`);
        }
        if (o.probeOnly)
            return { done: 0, open: 0, log: mgr.log, reason: "probe only" };
        mgr.assign();
        mgr.event("board", { project: basename(project), cards: K.list().filter((c) => c.type !== "epic" && ["ready", "running", "blocked", "review", "done"].includes(c.status)).map((c) => ({ key: c.key, title: c.title, status: c.status, agent: c.assignee ?? null, kind: kindOf(c) })) });
        const seen = new Map();
        // tool activity for the timeline (what each agent is doing right now): which file it writes, which command it runs
        const onEv = (ev) => {
            if (ev.type !== "tool_start")
                return;
            crit.noteEvent(ev); // progress of critical cards; race copies' tool calls go to the timeline
            const c = K.list("running").find((x) => x.session_id === ev.sessionId);
            if (!c)
                return;
            const a = ev.args ?? {};
            const what = String(a.path ?? a.file ?? a.command ?? a.query ?? a.url ?? "").replace(project + "/", "").slice(0, 120);
            mgr.event("tool", { card: c.key, agent: c.assignee ?? "local", tool: ev.name, what });
        };
        rt.on("event", onEv);
        const release = holdTicker(rt);
        let lastReprobe = Date.now();
        const stopAt = o.minutes ? Date.now() + o.minutes * 60_000 : Infinity;
        let reason = "";
        try {
            for (;;) {
                if (o.signal?.aborted || existsSync(join(project, "STOP")) || Date.now() > stopAt) {
                    reason = "stop requested";
                    break;
                }
                // agents benched by a failed probe or model errors are checked again every 10 minutes and rejoin when they answer
                if (Date.now() - lastReprobe > 10 * 60_000) {
                    lastReprobe = Date.now();
                    try {
                        const gone = (await import("../tools/backends.js")).reapOrphans([project]);
                        if (gone.length) {
                            out(`swarm: stopped ${gone.length} orphaned process(es) left in ${project}`);
                            mgr.event("reap", { pids: gone });
                        }
                    }
                    catch { /* best effort */ }
                    const away = agents.filter((a) => !a.healthy && ["probe", "model"].includes(a.benchedFor));
                    if (away.length) {
                        await probeAgents(rt, away, 60_000);
                        for (const a of away.filter((x) => x.healthy)) {
                            a.fails = 0;
                            mgr.event("unbench", { agent: a.name, reason: "answered again" });
                            out(`swarm: ${a.name} answers again and rejoins`);
                        }
                    }
                }
                const benched = mgr.benchNonFinishers();
                if (benched.length)
                    out(`swarm: benched ${benched.join(", ")} (no card finished on this project)`);
                const rescued = mgr.rescueBlocked();
                if (rescued.length)
                    out(`swarm: second chance for blocked card(s): ${rescued.join(", ")}`);
                mgr.assign();
                const started = await K.tick();
                // a critical card stuck without progress for kanban.swarm_race_minutes: race it on a fast free agent (or reassign)
                try {
                    await crit.tick();
                }
                catch (e) {
                    out(`swarm: critical-path check failed: ${e.message.split("\n")[0]}`);
                }
                let finished = false;
                for (const c of K.list()) {
                    const prev = seen.get(c.id);
                    if (prev === c.status)
                        continue;
                    seen.set(c.id, c.status);
                    if (c.status === "running" && prev !== undefined) {
                        mgr.event("start", { card: c.key, agent: c.assignee ?? "local", title: c.title });
                        out(`  ▶ ${c.key} → ${c.assignee ?? "local"}: ${c.title.slice(0, 70)}`);
                    }
                    if (prev === "running" && c.status !== "running" && Date.now() - Number(c.env_wait_at ?? 0) < 120_000) {
                        out(`  ⏸ ${c.key} waits: the project's ready check fails (another card's change); not counted for ${c.assignee ?? "local"}`);
                    }
                    // an attempt the critical path stopped (race won, reassigned) or whose winner it already credited: not counted again
                    else if (prev === "running" && c.status !== "running" && crit.consume(c.id)) {
                        finished = true;
                        out(`  ⇄ ${c.key} (${c.assignee ?? "local"}) → ${c.status} (critical path)`);
                    }
                    else if (prev === "running" && c.status !== "running") {
                        finished = true;
                        const modelErr = isModelError(c.result);
                        mgr.noteResult(c, c.status === "done", modelErr);
                        out(`  ${c.status === "done" ? "✔" : "↺"} ${c.key} (${c.assignee ?? "local"}) → ${c.status}`);
                    }
                }
                if (finished)
                    try {
                        writeSwarmWiki(rt, project, mgr);
                    }
                    catch { /* next round */ } // the wiki stays current during the run
                // a finished major app gets its how-to videos next (kanban.tutorials: false turns this off); the swarm keeps going.
                // Also when the board is stuck with only blocked cards (and cards waiting on them) left: the app is built apart
                // from those, so its videos are made instead of waiting for a person (GridSight 2026-12-08 stopped at 136/142
                // with no videos). Returns true when cards were added; addTutorialCards adds them once per board.
                const addVideos = async (why) => {
                    if (rt.cfg.data.kanban?.tutorials === false || o.probeOnly)
                        return false;
                    try {
                        const { addTutorialCards, appNameOf } = await import("./tutorials.js");
                        const keys = addTutorialCards(K, project, appNameOf(project), rt.cfg.data.kanban?.tutorial_opts ?? {});
                        if (!keys.length)
                            return false;
                        out(`swarm: ${why}; added how-to video card(s) ${keys.join(", ")} (app-tutorial-video skill)`);
                        mgr.event("tutorials", { cards: keys, why });
                        mgr.assign();
                        return true;
                    }
                    catch (e) {
                        out(`swarm: could not add how-to video cards: ${e.message.split("\n")[0]}`);
                        return false;
                    }
                };
                if (!K.list().filter((c) => c.type !== "epic" && ["ready", "running"].includes(c.status)).length) {
                    if (await addVideos("board finished"))
                        continue;
                    reason = "board finished";
                    break;
                }
                if (!started && !K.list("running").length && !K.ready().length && !crit.busy()) {
                    // cards that only wait out a rate-limit back-off are not "nothing to do": sleep until the first may run again
                    // (pixel4a-lab, 2026-11-29: the run ended at once while three ready cards sat in a 10-minute back-off)
                    const next = K.nextRetry();
                    if (next && next < stopAt) {
                        out(`swarm: waiting for a rate-limit back-off until ${new Date(next).toLocaleTimeString()}`);
                        await sleepOrAbort(Math.max(5_000, next - Date.now() + 1_000), o.signal);
                        continue;
                    }
                    if (await addVideos("only blocked cards left"))
                        continue;
                    reason = "nothing can start (blocked or waiting on dependencies)";
                    break;
                }
                await sleepOrAbort((o.intervalS ?? 20) * 1000, o.signal);
            }
            out(`swarm: ${reason}; waiting for running cards`);
            while (!o.signal?.aborted && K.list("running").length)
                await sleepOrAbort(10_000, o.signal);
            if (!o.signal?.aborted)
                await K.drain?.();
        }
        finally {
            await crit.stop().catch(() => undefined);
            rt.off("event", onEv);
            release();
        }
        const cards = K.list().filter((c) => c.type !== "epic");
        const done = cards.filter((c) => c.status === "done").length;
        mgr.event("finish", { reason, done, open: cards.length - done });
        try {
            const pages = writeSwarmWiki(rt, project, mgr);
            out(`swarm wiki: ${pages.join(", ")}`);
        }
        catch (e) {
            out(`swarm wiki not written: ${e.message}`);
        }
        out(`swarm timeline: ${mgr.log}`);
        return { done, open: cards.length - done, log: mgr.log, reason };
    }
    finally {
        if (o.board)
            rt.kanban.boards.pin(prevPin);
        rt.kanban.swarmManaged = wasManaged;
    }
}
/** The harness repo's media/swarm folder (live view page and video recorder). */
export const swarmMediaDir = () => resolve(dirname(fileURLToPath(import.meta.url)), "../../../media/swarm");
/** Record the narrated time-lapse of a project's swarm build (16:9 and 9:16) with media/swarm/record.mjs. */
export async function recordSwarmVideos(project, app, outDir, log = console.log) {
    const rec = join(swarmMediaDir(), "record.mjs");
    if (!existsSync(rec)) {
        log(`video: ${rec} missing, skipped`);
        return;
    }
    for (const vertical of [false, true]) {
        await new Promise((done) => {
            const p = spawn(process.execPath, [rec, project, "--app", app, "--id", `${basename(project)}-swarm`, "--out", outDir], { env: { ...process.env, VERTICAL: vertical ? "1" : "0" }, stdio: ["ignore", "pipe", "pipe"] });
            let txt = "";
            p.stdout.on("data", (d) => (txt += d));
            p.stderr.on("data", (d) => (txt += d));
            p.on("close", (code) => { log(`video${vertical ? " 9:16" : " 16:9"}: ${code === 0 ? txt.trim().split("\n").pop() : `failed (${code}) ${txt.slice(-300)}`}`); done(); });
        });
    }
}
/**
 * Cards build in their own git worktrees only when the app's checkout has a commit and no uncommitted changes; otherwise
 * every agent edits the same folder at once (GridSight, 2026-11-28: a fresh repo with no commit). Make the first commit
 * (with a .gitignore for the harness's own files) when there is none, and report a dirty checkout.
 */
/** Files that run the board, not card work: the stash left run-swarm.sh in it on 2026-12-05 and the board could not start. */
const OPERATIONAL = /^(STOP|run-[\w.-]+\.sh|[\w.-]+\.log)$/;
export function ensureRepo(dir, log = console.log, o = {}) {
    if (resolve(dir) === resolve(homedir()))
        throw new Error(`refusing to initialize/stash git in home directory (${dir})`);
    const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    if (!existsSync(join(dir, ".git")))
        git("init", "-q", "-b", "main");
    let head = true;
    try {
        git("rev-parse", "--verify", "HEAD");
    }
    catch {
        head = false;
    }
    if (!head) {
        const gi = join(dir, ".gitignore");
        if (!existsSync(gi))
            writeFileSync(gi, ".stitap/\n.stitap-worktrees/\n*.log\nnode_modules/\nSTOP\n");
        git("add", "-A");
        // the project's commit-key hook (one card key per commit) does not apply to the project's first commit
        git("-c", "core.hooksPath=/dev/null", "-c", "user.name=stitaP swarm", "-c", "user.email=swarm@example.invalid", "commit", "-qm", "Project start (before the swarm)");
        log(`  first commit made in ${dir} (cards need it to build in their own worktrees)`);
    }
    else {
        // work left uncommitted in the main checkout (a stopped run, cards that ran before worktrees) blocks every worktree and
        // later merges: stash it (kept in `git stash list`, not deleted) so cards get their own worktrees again
        const dirty = git("status", "--porcelain").split("\n").filter((l) => l && !/\.stitap(-worktrees|-protected)?(\/|$)/.test(l.slice(3)) && !OPERATIONAL.test(l.slice(3).replace(/^"|"$/g, "")));
        // a board without worktrees (kanban.worktrees off) builds in this checkout: the uncommitted files are the running cards'
        // work, and they resume from them after a restart. Stashing them hid that work at every restart (DineFlow 2026-12-06:
        // five stashes in four hours took the shared test fixture, two cards' tests and a tutorial script)
        if (dirty.length && o.stash === false)
            log(`  ${dirty.length} uncommitted change(s) kept in ${dir}: this board builds in the checkout (no worktrees), so resumed cards continue from them`);
        else if (dirty.length) {
            // the harness's own files stay out of the stash: listed in this repo's local ignore file (.git/info/exclude), never
            // as pathspec excludes (git refuses an exclude of an already ignored path and leaves the stash half done)
            try {
                const ex = join(dir, ".git", "info", "exclude");
                const have = existsSync(ex) ? readFileSync(ex, "utf8") : "";
                const add = [".stitap/", ".stitap-worktrees/", ".stitap-protected", "STOP", "run-*.sh", "*.log"].filter((x) => !have.split("\n").includes(x));
                if (add.length) {
                    mkdirSync(join(dir, ".git", "info"), { recursive: true });
                    writeFileSync(ex, `${have}${have && !have.endsWith("\n") ? "\n" : ""}${add.join("\n")}\n`);
                }
            }
            catch { /* a worktree's .git is a file: skip */ }
            git("-c", "user.name=stitaP swarm", "-c", "user.email=swarm@example.invalid", "stash", "push", "--include-untracked", "-m", `swarm start ${new Date().toISOString()}: ${dirty.length} uncommitted change(s) left in the checkout`);
            log(`  stashed ${dirty.length} uncommitted change(s) left in ${dir} (git stash list) so cards build in their own worktrees`);
        }
    }
}
/**
 * Build several apps one after another with the swarm: for each project folder with a design doc (design/*.md), draft the
 * board from it (resumes an unfinished draft), approve it, run the swarm on it, then record its videos. A folder whose
 * .stitap/swarm-done exists is skipped; a STOP-ALL file next to the folders stops before the next app. When the running
 * app stalls with idle agents, the next app opens next to it (buildAppsHeld, parallel-apps.ts).
 */
export async function buildApps(rt, dirs, o = {}) {
    const release = holdTicker(rt);
    try {
        return await buildAppsHeld(rt, dirs, o);
    }
    finally {
        release();
    }
}
/**
 * The apps in order, each with its own design, approval, git check, swarm loop, videos, wiki and STOP file. While the build
 * is stalled (free agents with nothing they may start for kanban.swarm_idle_minutes, default 10) the next app opens next to
 * the running ones, up to kanban.swarm_parallel_apps (default 2): parallel-apps.ts, PortalForge US0258, 2026-12-08.
 */
async function buildAppsHeld(rt, dirs, o) {
    const { designToBoard } = await import("./design.js");
    const P = await import("./parallel-apps.js");
    const base = o.log ?? ((l) => console.log(l));
    const fleet = P.AppFleet.fromConfig(rt);
    // the board's own allocator stands down until the last loop ends (each runSwarm restores what it found: true)
    const wasManaged = rt.kanban.swarmManaged;
    rt.kanban.swarmManaged = true;
    // the profile's own KanbanBoard goes to an app that starts alone; an app opened next to another gets its own (kanbanView),
    // so the loops never move each other's pin, worker set or worktrees
    let ownInUse = false;
    const jobs = dirs.map((x) => resolve(x)).map((d, rank) => ({
        slug: basename(d),
        stopRequested: () => existsSync(o.stopFile ?? join(dirname(d), "STOP-ALL")),
        run: async () => {
            const own = !ownInUse;
            if (own)
                ownInUse = true;
            // with two apps at once every line says which app it is about
            const out = (l) => base(fleet.apps.size > 1 ? `[${basename(d)}] ${l}` : l);
            try {
                return await buildOneApp(own ? rt : P.kanbanView(rt), d, rank, o, out, designToBoard, fleet);
            }
            finally {
                if (own)
                    ownInUse = false;
            }
        },
    }));
    try {
        return (await P.runAppQueue(jobs, fleet, { signal: o.signal, log: base })).filter((r) => !!r);
    }
    finally {
        rt.kanban.swarmManaged = wasManaged;
    }
}
async function buildOneApp(rt, d, rank, o, out, designToBoard, fleet) {
    const slug = basename(d);
    const marker = join(d, ".stitap", "swarm-done");
    if (existsSync(marker)) {
        out(`${slug}: already built, skipped`);
        return null;
    }
    const docDir = join(d, "design");
    const doc = existsSync(docDir) ? readdirSync(docDir).filter((f) => /\.md$/i.test(f)).sort()[0] : undefined;
    if (!doc) {
        out(`${slug}: no design/*.md, skipped`);
        return null;
    }
    const title = readFileSync(join(docDir, doc), "utf8").match(/^#\s+(.+)$/m)?.[1] ?? slug;
    const app = title.split(":")[0].trim();
    out(`── ${app} (${d})`);
    // the app's board: the newest board of this project folder that has cards (a design names it after the folder, or
    // "<folder> (2)" when that name is taken), else a new design
    const mine = rt.kanban.boards.list({ archived: false }).filter((b) => b.name === slug || b.name.startsWith(`${slug} (`))
        .filter((b) => rt.kanban.list(undefined, b.id).some((c) => c.type !== "epic"));
    let board = mine.at(-1)?.name;
    // a board of this app that exists but read as empty is a busy database (a restart right after other harness processes
    // stopped), not a missing plan: read again before drafting, or a 79-card board gets re-planned (PortalForge, 2026-12-09)
    for (let i = 0; !board && i < 5 && rt.kanban.boards.list({ archived: false }).some((b) => b.name === slug); i++) {
        await new Promise((r) => setTimeout(r, 2000));
        board = rt.kanban.boards.list({ archived: false }).filter((b) => (b.name === slug || b.name.startsWith(`${slug} (`)) && rt.kanban.list(undefined, b.id).some((c) => c.type !== "epic")).at(-1)?.name;
    }
    if (!board) {
        const r = await designToBoard(rt, { source: join(docDir, doc), project: d, board: slug, maxSearches: o.searches ?? 6, signal: o.signal, onProgress: (p) => out(`  [${p.stage}] ${p.message}`) });
        out(`  draft board "${r.board.name}": ${r.stories} stories in ${r.epics} epics`);
        board = r.board.name;
    }
    ensureRepo(d, out, { stash: !!rt.kanban.cfg?.worktrees });
    const a = rt.kanban.boards.approve(board, { use: false });
    rt.kanban.boards.pin(board);
    out(`  approved ${a.approved.length} card(s); this swarm works board "${a.board.name}"`);
    const loop = fleet.join(slug, rt.kanban.boards.activeId(), rank, rt.kanban);
    let r;
    try {
        r = await runSwarm(rt, { ...o, log: out, project: d, onManager: (m) => { fleet.attach(loop, m); o.onManager?.(m); } });
    }
    finally {
        fleet.leave(loop);
    }
    if (o.videos !== false)
        await recordSwarmVideos(d, app, o.videoDir ?? join(swarmMediaDir(), "out"), out);
    if (r.reason === "board finished")
        writeFileSync(marker, new Date().toISOString());
    out(`${app}: ${r.done} done, ${r.open} open (${r.reason})`);
    return { app, done: r.done, open: r.open, reason: r.reason };
}
/**
 * Record a swarm run in the capability wiki, next to the module pages, so later runs and later apps learn from it:
 *   wiki/swarm/<app>.md       who built which card, how long, retries, benched agents, modules recorded for reuse
 *   wiki/agents/<agent>.md    each agent's track record by kind of card (done, failed, typical minutes), across apps
 *   wiki/agents/records.json  the same numbers the Manager reads when it assigns cards
 * Written from the timeline and the board, never by a model: these pages are facts.
 */
/** How well the swarm ran cards at the same time, from its timeline and the board. */
export function concurrency(evs, cards) {
    const t = (e) => Date.parse(e.at);
    const open = new Map();
    const spans = [];
    for (const e of evs) {
        if (!e.card)
            continue;
        if ((e.type === "start" || e.type === "tool") && !open.has(e.card))
            open.set(e.card, t(e));
        if ((e.type === "done" || e.type === "failed") && open.has(e.card)) {
            spans.push([open.get(e.card), t(e), e.agent]);
            open.delete(e.card);
        }
    }
    const end = evs.length ? t(evs[evs.length - 1]) : 0;
    for (const [k, s0] of open)
        spans.push([s0, end, k]);
    const pts = spans.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let cur = 0, peak = 0, last = 0, parallelMs = 0, busyMs = 0;
    for (const [x, d] of pts) {
        if (cur >= 2)
            parallelMs += x - last;
        if (cur >= 1)
            busyMs += x - last;
        cur += d;
        peak = Math.max(peak, cur);
        last = x;
    }
    const agentsAtOnce = new Set(spans.map((s) => s[2])).size;
    const merged = cards.filter((c) => (c.comments ?? []).some((k) => /^Merged \d+ commit|Worktree removed/.test(k.text))).length;
    const conflicts = cards.filter((c) => (c.comments ?? []).some((k) => /^Could not merge/.test(k.text))).length;
    return { peak, parallelMin: Math.round(parallelMs / 6000) / 10, busyMin: Math.round(busyMs / 6000) / 10, agentsAtOnce, merged, conflicts, finished: spans.filter((s) => s[1] !== end || !open.size).length };
}
export function writeSwarmWiki(rt, project, mgr) {
    const root = swarmWikiDir(rt);
    const app = basename(project);
    mkdirSync(join(root, "swarm"), { recursive: true });
    mkdirSync(join(root, "agents"), { recursive: true });
    const evs = readFileSync(mgr.log, "utf8").split("\n").filter(Boolean).map((l) => { try {
        return JSON.parse(l);
    }
    catch {
        return null;
    } }).filter(Boolean);
    const K = rt.kanban;
    const cards = K.list().filter((c) => c.type !== "epic");
    const by = new Map();
    for (const e of evs) {
        if (!e.agent)
            continue;
        const x = by.get(e.agent) ?? { done: [], failed: [], tools: 0 };
        by.set(e.agent, x);
        if (e.type === "done")
            x.done.push(`${e.card}${e.minutes ? ` (${e.minutes} min)` : ""}`);
        if (e.type === "failed")
            x.failed.push(e.card);
        if (e.type === "tool")
            x.tools++;
    }
    const benched = evs.filter((e) => e.type === "bench" || (e.type === "probe" && !e.healthy)).map((e) => `${e.agent}: ${e.reason ?? "did not answer the probe"}`);
    const proj = resolve(project);
    const mods = loadIndex(globalIndexPath(rt.home, rt.cfg.data.capabilities?.global_path)).caps.filter((c) => c.project === proj);
    const first = evs[0]?.at, last = evs[evs.length - 1]?.at;
    const hours = first && last ? ((Date.parse(last) - Date.parse(first)) / 3.6e6).toFixed(1) : "?";
    const page = [`# Swarm build: ${app}`, "",
        `Project: ${proj}  `, `Run: ${first ?? "?"} → ${last ?? "?"} (${hours} h)  `, `Cards: ${cards.filter((c) => c.status === "done").length} done of ${cards.length}`, "",
        "## Agents", "", "| agent | model | cards done | retried | tool calls |", "|---|---|---|---|---|",
        ...mgr.agents.map((a) => { const x = by.get(a.name); return `| ${a.name} | ${a.def.model?.name ?? "main"} | ${x?.done.length ?? 0} | ${x?.failed.length ?? 0} | ${x?.tools ?? 0} |`; }), "",
        "## Who built what", "", ...[...by.entries()].filter(([, x]) => x.done.length).map(([a, x]) => `- **${a}**: ${x.done.join(", ")}`), "",
        "## Cards still open", "", ...(cards.filter((c) => c.status !== "done").map((c) => `- ${c.key} [${c.status}] ${c.title}${c.assignee ? ` (${c.assignee})` : ""}`).slice(0, 60)), "",
        "## Running cards at the same time", "", ...(() => {
            const c = concurrency(evs, cards);
            return [
                `- Most cards built at once: ${c.peak} (by ${c.agentsAtOnce} agent(s) over the run)`,
                `- Minutes with two or more cards building at once: ${c.parallelMin} of ${c.busyMin} busy minutes`,
                `- Worktrees merged into the main branch: ${c.merged}; merge conflicts sent to review: ${c.conflicts}`
            ];
        })(), "",
        "## Benched agents", "", ...(benched.length ? benched.map((b) => `- ${b}`) : ["- none"]), "",
        "## Modules recorded for reuse", "", ...(mods.length ? mods.map((m) => `- \`${m.source}\` (${(m.exports ?? []).slice(0, 6).join(", ")}) built by ${m.origin?.by ?? "?"} on ${m.origin?.card ?? "?"}`) : ["- none yet"]), ""];
    const out = [];
    writeFileSync(join(root, "swarm", `${app}.md`), page.join("\n"));
    out.push(`swarm/${app}.md`);
    writeFileSync(join(root, "agents", "records.json"), JSON.stringify(mgr.records, null, 1));
    out.push("agents/records.json");
    for (const a of mgr.agents) {
        const r = mgr.records[a.name] ?? {};
        const med = (m) => m.length ? [...m].sort((x, y) => x - y)[Math.floor(m.length / 2)] : undefined;
        const lines = [`# Swarm agent: ${a.name}`, "", `Model: ${a.def.model?.name ?? "main model"}  `, `Strengths (config): ${a.strengths.join(", ")}  `, `Cards at once: ${a.max}`, "",
            "## Track record by kind of card (all apps)", "", "| kind | done | failed | success | typical minutes |", "|---|---|---|---|---|",
            ...Object.entries(r).map(([k, x]) => `| ${k} | ${x.done} | ${x.failed} | ${Math.round(100 * successRate(mgr.records, a.name, k))}% | ${med(x.minutes) ?? "-"} |`),
            "", "The Manager prefers, among agents with room, the one with the best record for a card's kind."];
        writeFileSync(join(root, "agents", `${a.name}.md`), lines.join("\n") + "\n");
        out.push(`agents/${a.name}.md`);
    }
    return out;
}
