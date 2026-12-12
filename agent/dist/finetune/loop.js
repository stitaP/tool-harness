/**
 * Fine-tuning loop run by the harness:
 *
 *   data → train (rust_trainer) → serve the adapter (rie-server) → evaluate closed-book (swarm judges)
 *        → analyse why items passed or failed → write lessons → add targeted data for the failed facts → next round
 *
 * It stops when the held-out pass rate reaches the target, when the round limit is reached, or when <runDir>/STOP exists.
 * All state is in <runDir>/state.json (the dashboard reads it); every round keeps its data, adapter and evaluation.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildAgents, runTasks, splitPages, makeUnits, augmentPrompt, verifyPrompt, parsePairs, parseJson, badPair, dedupe, similar, classifySkill, toSft } from "../dataset/qa.js";
import { buildGrounded } from "../dataset/grounded.js";
import { keyFacts, recallOf, looping, summarize, decideNext, buildLessons, lessonsMarkdown, PASS_SCORE } from "./analyze.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJsonl = (p) => existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
const hashN = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
} return (h >>> 0); };
class Store {
    dir;
    state;
    last = 0;
    constructor(dir, init) {
        this.dir = dir;
        mkdirSync(dir, { recursive: true });
        const p = join(dir, "state.json");
        this.state = existsSync(p) ? { ...init, ...JSON.parse(readFileSync(p, "utf8")) } : init;
    }
    save(force = true) { const now = Date.now(); if (!force && now - this.last < 1500)
        return; this.last = now; this.state.updated = new Date().toISOString(); writeFileSync(join(this.dir, "state.json"), JSON.stringify(this.state)); }
    event(type, data = {}) { appendFileSync(join(this.dir, "events.jsonl"), JSON.stringify({ t: new Date().toISOString(), type, ...data }) + "\n"); }
    set(phase, message) { this.state.phase = phase; this.state.message = message; this.event("phase", { phase, message }); this.save(); }
}
function run(cmd, args, onLine, store, key) {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    if (store && key && child.pid) {
        store.state.pids[key] = child.pid;
        store.save();
    }
    let buf = "";
    const feed = (d) => { buf += d.toString(); let i; while ((i = buf.search(/[\r\n]/)) >= 0) {
        const l = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (l.trim())
            onLine(l);
    } };
    child.stdout.on("data", feed);
    child.stderr.on("data", feed);
    return { child, done: new Promise((res) => child.on("close", (c) => { if (store && key) {
            delete store.state.pids[key];
            store.save();
        } res(c ?? -1); })) };
}
async function httpJson(url, body, ms = 900_000) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    if (!r.ok)
        throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
}
const stripThink = (t) => t.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
function buildEvalSet(o, valid, trainRows, byQ, changed, open) {
    const unitOf = (r) => r.unit ?? byQ.get(r.messages.find((m) => m.role === "user").content)?.unit ?? "";
    const pick = (xs, n, salt) => (n > 0 && xs.length > n ? [...xs].sort((a, b) => hashN(salt + a.id) - hashN(salt + b.id)).slice(0, n) : xs);
    const mk = (kind) => (r) => {
        const ref = r.messages.find((m) => m.role === "assistant").content;
        const v = byQ.get(r.messages.find((m) => m.role === "user").content);
        return { id: r.id, kind, messages: r.messages.filter((m) => m.role !== "assistant"), reference: ref, type: r.question_type ?? "fact", page: Number(String(r.page_ref ?? "").match(/\d+/)?.[0] ?? 0), topic: r.topic ?? v?.topic ?? "", unit: unitOf(r) || (v?.unit ?? "") };
    };
    // every held-out question from a changed section is always asked, so the update is always measured
    const must = valid.filter((r) => changed.has(unitOf(r)));
    const rest = valid.filter((r) => !changed.has(unitOf(r)));
    const vSet = [...must, ...pick(rest, Math.max(0, (o.evalValid || rest.length) - must.length), "v")];
    const oSet = open.length ? [...open.filter((r) => changed.has(unitOf(r))), ...pick(open.filter((r) => !changed.has(unitOf(r))), o.evalOpen ?? 40, "o")] : [];
    return [...vSet.map(mk("valid")), ...pick(trainRows, o.evalProbe, "p").map(mk("probe")), ...oSet.map(mk("open"))];
}
async function askModel(endpoint, model, q, maxTokens) {
    const j = await httpJson(endpoint, { model, messages: q.messages, temperature: 0, max_tokens: maxTokens, chat_template_kwargs: { enable_thinking: false } });
    return { text: stripThink(j.choices?.[0]?.message?.content ?? ""), truncated: j.choices?.[0]?.finish_reason === "length" };
}
function judgePrompt(batch) {
    const system = `You grade a small model's answers against reference answers taken from a software manual. The model answered from memory. For each item give a score 0-100:\n` +
        `- 90-100: states all the essential facts of the reference correctly (names, values, defaults, steps, paths); extra correct detail and different wording are fine.\n` +
        `- 70-89: the essential facts are right, a minor detail is missing or slightly off.\n` +
        `- 40-69: some essential facts right, others missing or wrong.\n` +
        `- 0-39: mostly wrong, invented specifics (wrong names, menus, values, commands), off topic, or a repetition loop.\n` +
        `Invented or contradicting specifics are worse than omissions. Judge facts, not style or length.\n` +
        `Reply with ONLY JSON: {"results":[{"i":0,"score":85,"reason":"short"}, ...]} with one entry per item.`;
    const user = batch.map((b, i) => `#${i}\nQUESTION: ${b.question}\nREFERENCE: ${b.reference.slice(0, 2200)}\nMODEL ANSWER: ${b.answer.slice(0, 2200) || "(empty)"}`).join("\n\n---\n\n");
    return { system, user };
}
async function judge(agents, items, log) {
    const tasks = [];
    for (let i = 0; i < items.length; i += 5) {
        const batch = items.slice(i, i + 5);
        tasks.push({ key: `judge_${i}`, kind: "verify", allowed: agents.map((_, j) => agents[(i / 5 + j) % agents.length].name), run: async (a) => {
                const p = judgePrompt(batch);
                const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results ?? [];
                if (!res.length)
                    throw new Error("no grades parsed");
                for (const g of res) {
                    const it = batch[Number(g.i)];
                    if (it && Number.isFinite(Number(g.score))) {
                        it.score = Math.max(0, Math.min(100, Number(g.score)));
                        it.judged = true;
                        it.reason = String(g.reason ?? "").slice(0, 200);
                    }
                }
            } });
    }
    await runTasks(agents, tasks, 2, log);
}
async function evaluate(o, endpoint, set, paraphrases, judges, store, rs, log, changed = new Set()) {
    const items = [];
    rs.total = set.length;
    rs.done = 0;
    for (const q of set) {
        let text = "", truncated = false;
        try {
            ({ text, truncated } = await askModel(endpoint, "Qwen3-4B-Q8_0", q, o.evalMaxTokens));
        }
        catch (e) {
            text = "";
            log(`  ask failed: ${String(e.message).slice(0, 100)}`);
        }
        const recall = recallOf(text, q.reference);
        items.push({ id: q.id, kind: q.kind, question: q.messages[q.messages.length - 1].content, reference: q.reference, answer: text, score: recall ?? 0, judged: false, recall, loop: looping(text), truncated,
            type: q.type, page: q.page, topic: q.topic, unit: q.unit, refChars: q.reference.length, keyFacts: keyFacts(q.reference).length, paraphrases: paraphrases.get(`${q.unit}|${q.topic}`) ?? 0, changed: changed.has(q.unit) });
        rs.done++;
        store.save(false);
    }
    store.set("judge", `grading ${items.length} answers with ${judges.map((a) => a.name).join(", ")}`);
    await judge(judges, items, log);
    for (const it of items)
        if (it.loop)
            it.score = Math.min(it.score, 30);
    return items;
}
// ───────────────────────── augmentation ─────────────────────────
async function augment(o, agents, failed, units, trainQs, validQs, extraPath, round, log) {
    const byUnit = new Map();
    for (const f of failed)
        if (f.unit && units.has(f.unit)) {
            const k = f.unit;
            (byUnit.get(k) ?? byUnit.set(k, []).get(k)).push(f);
        }
    const existing = [...trainQs, ...validQs];
    const accepted = [];
    const tasks = [];
    let idx = 0;
    for (const [uid, fs] of byUnit) {
        const unit = units.get(uid);
        const targets = [...new Map(fs.map((f) => [f.topic, f])).values()].slice(0, 4).map((f) => ({ topic: f.topic, question: f.question, answer: f.reference }));
        const names = agents.map((_, j) => agents[(idx + j) % agents.length].name);
        idx++;
        tasks.push({ key: `aug_${round}_${uid}`, kind: "gen", allowed: names, run: async (a) => {
                const p = augmentPrompt(unit, targets, o.augmentPerTopic, [...targets.map((t) => t.question), ...existing.filter((q) => unit.text.toLowerCase().includes(q.toLowerCase().slice(0, 12))).slice(0, 30)], o.guide);
                const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.7, maxTokens: a.maxOut });
                let pairs = parsePairs(r.content ?? "").filter((x) => !badPair(x));
                pairs = pairs.filter((x) => !existing.some((q) => similar(q, x.question) >= 0.75));
                pairs = dedupe(pairs);
                if (!pairs.length)
                    throw new Error("no usable pairs");
                // a different agent checks them against the page text
                const checker = agents.find((x) => x.name !== a.name && !x.benched) ?? a;
                const vp = verifyPrompt(unit, pairs);
                const vr = await checker.prov.chat({ messages: [{ role: "system", content: vp.system }, { role: "user", content: vp.user }], temperature: 0.1, maxTokens: checker.maxOut });
                const results = parseJson(vr.content ?? "")?.results ?? [];
                pairs.forEach((x, i) => {
                    const g = results.find((y) => Number(y.i) === i);
                    if (!g || g.verdict === "reject" || Number(g.score) < 4)
                        return;
                    const fin = g.verdict === "fix" && g.answer ? { ...x, answer: String(g.answer).trim() } : x;
                    if (badPair(fin))
                        return;
                    accepted.push({ ...fin, unit: uid, pages: unit.pages, by: a.name, checkedBy: checker.name, verdict: g.verdict === "fix" ? "fix" : "pass", score: Number(g.score), skill: classifySkill(unit.text) });
                });
            } });
    }
    await runTasks(agents, tasks, 2, log);
    for (const v of accepted) {
        existing.push(v.question);
        appendFileSync(extraPath, JSON.stringify({ ...v, round }) + "\n");
    }
    return accepted.length;
}
// ───────────────────────── the loop ─────────────────────────
export async function runFinetune(cfg, o) {
    const log = o.log ?? ((s) => console.log(s));
    const passScore = o.passScore ?? PASS_SCORE;
    const dir = resolve(o.runDir);
    const store = new Store(dir, { status: "idle", phase: "start", message: "", round: 0, updated: "", startedAt: new Date().toISOString(), target: o.target, passScore, opts: { ...o, log: undefined }, dataset: { train: 0, valid: 0, extra: 0 }, rounds: [], pids: {} });
    const S = store.state;
    S.status = "running";
    S.target = o.target;
    S.passScore = passScore;
    S.error = undefined;
    store.save();
    const children = new Set();
    const stopFile = join(dir, "STOP");
    const stopped = () => existsSync(stopFile);
    const kill = () => { for (const c of children)
        try {
            c.kill("SIGTERM");
        }
        catch { /* gone */ } };
    process.on("SIGINT", () => { kill(); S.status = "stopped"; store.save(); process.exit(130); });
    try {
        const baseTrain = readJsonl(o.train), valid = readJsonl(o.valid), verified = readJsonl(o.verified);
        if (!valid.length)
            throw new Error(`no held-out questions in ${o.valid}`);
        const byQ = new Map(verified.map((v) => [v.question, v]));
        const pages = splitPages(readFileSync(o.doc, "utf8"));
        const units = new Map(makeUnits(pages, { from: o.fromPage ?? 5, prefix: "m" }).map((u) => [u.id, u]));
        const extraPath = join(dir, "extra_pairs.jsonl");
        const agents = buildAgents(cfg, o.agents, log), judges = o.judges?.length ? buildAgents(cfg, o.judges, log) : agents;
        if (!agents.length)
            throw new Error("no usable swarm agents");
        const trainQs = () => [...baseTrain, ...readJsonl(extraPath).map((v) => toSft(v, o.guide, 0.3))].map((r) => r.messages.find((m) => m.role === "user").content);
        // new pairs written by the loop get a grounded copy too when the dataset has grounded rows, at the same share
        const nGrounded = baseTrain.filter((r) => r.mode === "grounded").length;
        const groundedShare = nGrounded ? Math.min(1, nGrounded / Math.max(1, baseTrain.length - nGrounded)) : 0;
        const rowsNow = () => { const extra = readJsonl(extraPath); return [...baseTrain, ...extra.map((v) => toSft(v, o.guide, 0.3)), ...(groundedShare ? buildGrounded(extra, [...units.values()], groundedShare, {}, o.guide) : [])]; };
        const changedIds = new Set(o.changedUnits && existsSync(o.changedUnits) ? (JSON.parse(readFileSync(o.changedUnits, "utf8")).units ?? []) : []);
        const openRows = o.validGrounded ? readJsonl(o.validGrounded) : [];
        const closedTrain = baseTrain.filter((r) => r.mode !== "grounded");
        if (changedIds.size)
            log(`${changedIds.size} sections changed in the last manual update; their held-out questions are scored separately`);
        const evalSet = buildEvalSet(o, valid, closedTrain, byQ, changedIds, openRows);
        writeFileSync(join(dir, "evalset.json"), JSON.stringify(evalSet.map((q) => ({ id: q.id, kind: q.kind, topic: q.topic, page: q.page }))));
        const paraOf = (rows) => { const m = new Map(); for (const r of rows) {
            if (r.mode === "grounded")
                continue;
            const v = byQ.get(r.messages.find((x) => x.role === "user").content);
            const k = `${v?.unit ?? ""}|${r.topic ?? v?.topic ?? ""}`;
            m.set(k, (m.get(k) ?? 0) + 1);
        } return m; };
        if (o.lessonsFrom && existsSync(o.lessonsFrom) && !existsSync(join(dir, "lessons.json"))) {
            writeFileSync(join(dir, "lessons.json"), readFileSync(o.lessonsFrom));
            log("lessons from an earlier run copied in");
        }
        let lessons = existsSync(join(dir, "lessons.json")) ? JSON.parse(readFileSync(join(dir, "lessons.json"), "utf8")) : null;
        const serve = async (adapter) => {
            const args = ["-m", o.model, "--host", "127.0.0.1", "--port", String(o.port), "-c", "4096", "--kv", "q8_0", ...(adapter ? ["--lora", adapter] : [])];
            const r = run(o.rieServer, args, (l) => store.event("server", { line: l.slice(0, 200) }), store, "server");
            children.add(r.child);
            for (let i = 0; i < 180; i++) {
                try {
                    if ((await fetch(`http://127.0.0.1:${o.port}/health`)).ok)
                        return { child: r.child, endpoint: `http://127.0.0.1:${o.port}/v1/chat/completions` };
                }
                catch { /* starting */ }
                await sleep(1000);
            }
            r.child.kill("SIGTERM");
            throw new Error("the model server did not start");
        };
        // ── baseline: the model as it is served now (the existing adapter bundle), no new training
        if (!S.baseline && o.baselineEndpoint) {
            store.set("baseline", "asking the model that is served now (before any new training)");
            const rs = { done: 0, total: evalSet.length };
            const tmp = { n: 0, hyper: o.hyper, trainPairs: 0, extraPairs: 0, phase: "baseline", startedAt: new Date().toISOString(), train: { step: 0, total: 0, epoch: 0, loss: null, curve: [], secPerStep: 0 }, eval: rs };
            S.rounds = [tmp, ...S.rounds.filter((r) => r.n !== 0)];
            store.save();
            const items = await evaluate(o, o.baselineEndpoint, evalSet.filter((q) => q.kind !== "open"), new Map(), judges, store, rs, log, changedIds);
            const st = summarize(items, passScore);
            tmp.eval.stats = st;
            tmp.phase = "done";
            tmp.finishedAt = new Date().toISOString();
            S.baseline = { endpoint: o.baselineEndpoint, stats: st };
            writeFileSync(join(dir, "baseline_eval.json"), JSON.stringify({ stats: st, items }, null, 1));
            store.event("baseline", { passRate: st.passRate, valid: st.valid.passRate });
            store.save();
            lessons = buildLessons(lessons, { round: 0, hyper: o.hyper, trainPairs: 0, stats: st, note: "model served before new training" }, items);
            writeFileSync(join(dir, "lessons.json"), JSON.stringify(lessons, null, 1));
        }
        let hyper = { ...o.hyper };
        const firstRound = (S.rounds.filter((r) => r.n > 0).slice(-1)[0]?.n ?? 0) + 1;
        // resuming: take the settings the last finished round decided on
        const lastDone = S.rounds.filter((r) => r.n > 0 && r.finishedAt).slice(-1)[0];
        for (let n = lastDone ? lastDone.n + 1 : firstRound; n <= o.maxRounds; n++) {
            if (stopped()) {
                S.status = "stopped";
                S.message = "STOP file found";
                store.save();
                return S;
            }
            const rdir = join(dir, "rounds", `r${n}`);
            mkdirSync(rdir, { recursive: true });
            const known = S.rounds.find((r) => r.n === n && !r.finishedAt);
            if (known)
                hyper = known.hyper;
            else if (lastDone && n === lastDone.n + 1)
                hyper = JSON.parse(readFileSync(join(dir, "next_hyper.json"), "utf8"));
            const rows = rowsNow();
            let trainRows = rows;
            if (o.maxTrain > 0 && rows.length > o.maxTrain)
                trainRows = [...rows].sort((a, b) => hashN("t" + a.id) - hashN("t" + b.id)).slice(0, o.maxTrain);
            writeFileSync(join(rdir, "train.jsonl"), trainRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
            const batch = hyper.batch, total = Math.ceil(trainRows.length / batch) * hyper.epochs;
            const rs = known ?? { n, hyper, trainPairs: trainRows.length, extraPairs: trainRows.length - baseTrain.length, phase: "train", startedAt: new Date().toISOString(), train: { step: 0, total, epoch: 0, loss: null, curve: [], secPerStep: 0 } };
            rs.hyper = hyper;
            rs.trainPairs = trainRows.length;
            rs.extraPairs = Math.max(0, trainRows.length - baseTrain.length);
            rs.train.total = total;
            rs.phase = "train";
            if (!known)
                S.rounds.push(rs);
            S.round = n;
            S.dataset = { train: trainRows.length, valid: valid.length, extra: Math.max(0, rows.length - baseTrain.length) };
            store.save();
            // ── train
            const adapter = join(rdir, "adapter");
            if (!existsSync(join(rdir, "train.done"))) {
                store.set("train", `round ${n}: training ${trainRows.length} pairs, ${hyper.epochs} epochs, rank ${hyper.rank}, lr ${hyper.lr}`);
                rs.train.startedAt = rs.train.startedAt ?? new Date().toISOString();
                let lastT = Date.now(), lastS = rs.train.step;
                const args = ["train", "--model", o.model, "--data", join(rdir, "train.jsonl"), "--out", adapter, "--epochs", String(hyper.epochs), "--batch", String(hyper.batch), "--max-len", String(hyper.maxLen), "--layers", String(hyper.layers), "--rank", String(hyper.rank), "--alpha", String(hyper.alpha), "--lr", String(hyper.lr), "--heldout", "0", "--checkpoint-every", "20", ...(o.threads ? ["--threads", String(o.threads)] : [])];
                const t = run(o.trainer, args, (l) => {
                    appendFileSync(join(rdir, "train.log"), l + "\n");
                    const m = l.match(/step\s+(\d+)\/(\d+)\s+epoch\s+(\d+)\s+loss\s+([\d.]+)/);
                    if (!m)
                        return;
                    rs.train.step = Number(m[1]);
                    rs.train.total = Number(m[2]);
                    rs.train.epoch = Number(m[3]);
                    rs.train.loss = Number(m[4]);
                    rs.train.curve.push([rs.train.step, rs.train.loss]);
                    if (rs.train.curve.length > 600)
                        rs.train.curve = rs.train.curve.filter((_, i) => i % 2 === 0);
                    const now = Date.now();
                    if (rs.train.step > lastS) {
                        const per = (now - lastT) / 1000 / (rs.train.step - lastS);
                        rs.train.secPerStep = rs.train.secPerStep ? rs.train.secPerStep * 0.9 + per * 0.1 : per;
                        lastT = now;
                        lastS = rs.train.step;
                    }
                    S.message = `round ${n} step ${rs.train.step}/${rs.train.total} loss ${rs.train.loss}`;
                    store.save(false);
                }, store, "trainer");
                children.add(t.child);
                const code = await t.done;
                children.delete(t.child);
                if (stopped()) {
                    S.status = "stopped";
                    S.message = "STOP during training; rerun to resume from the checkpoint";
                    store.save();
                    return S;
                }
                if (code !== 0 || !existsSync(join(adapter, "adapter.gguf")))
                    throw new Error(`trainer failed (exit ${code}); see ${join(rdir, "train.log")}`);
                writeFileSync(join(rdir, "train.done"), new Date().toISOString());
                rs.train.finishedAt = new Date().toISOString();
                store.event("trained", { round: n, loss: rs.train.loss });
                store.save();
            }
            // ── serve + evaluate
            rs.phase = "eval";
            store.set("eval", `round ${n}: serving the new adapter on port ${o.port} and asking ${evalSet.length} questions with no source text`);
            const srv = await serve(adapter);
            let items;
            try {
                rs.eval = { done: 0, total: evalSet.length };
                items = await evaluate(o, srv.endpoint, evalSet, paraOf(trainRows), judges, store, rs.eval, log, changedIds);
            }
            finally {
                srv.child.kill("SIGTERM");
                children.delete(srv.child);
                await sleep(1500);
            }
            const stats = summarize(items, passScore);
            rs.eval.stats = stats;
            writeFileSync(join(rdir, "eval.json"), JSON.stringify({ stats, items }, null, 1));
            store.event("evaluated", { round: n, valid: stats.valid.passRate, probe: stats.probe.passRate, mean: stats.meanScore });
            // ── analyse, lessons, decide
            rs.phase = "analyse";
            store.set("analyse", `round ${n}: looking for what separates passes from failures`);
            lessons = buildLessons(lessons, { round: n, hyper, trainPairs: trainRows.length, stats, loss: rs.train.loss ?? undefined }, items);
            writeFileSync(join(dir, "lessons.json"), JSON.stringify(lessons, null, 1));
            writeFileSync(join(dir, "LESSONS.md"), lessonsMarkdown(lessons, o.guide));
            const next = decideNext(hyper, stats, lessons.history.filter((h) => h.round > 0));
            if (stats.open && stats.open.passRate < 0.7)
                next.actions.push(`reading skill is weak (${Math.round(stats.open.passRate * 100)}% with the excerpt in the prompt): raise --grounded in the dataset so more rows teach reading excerpts`);
            rs.analysis = { actions: next.actions, findings: lessons.findings, added: 0 };
            if (!S.best || stats.valid.passRate > S.best.validPass)
                S.best = { round: n, validPass: stats.valid.passRate };
            store.save();
            log(`round ${n}: held-out pass ${Math.round(stats.valid.passRate * 100)}%, train-question pass ${Math.round(stats.probe.passRate * 100)}%${stats.open ? `, with excerpts ${Math.round(stats.open.passRate * 100)}%` : ""}${stats.changed ? `, changed sections ${Math.round(stats.changed.passRate * 100)}%` : ""}, mean ${stats.meanScore}`);
            const metric = (o.targetOn ?? "closed") === "open" ? (stats.open?.passRate ?? 0) : (o.targetOn === "both" ? Math.min(stats.valid.passRate, stats.open?.passRate ?? 0) : stats.valid.passRate);
            if (metric >= o.target) {
                rs.phase = "done";
                rs.finishedAt = new Date().toISOString();
                S.status = "done";
                S.message = `target reached in round ${n}: ${Math.round(stats.valid.passRate * 100)}% held-out pass`;
                store.set("done", S.message);
                return S;
            }
            // ── fix the dataset: new, differently worded, fact-checked pairs for what failed
            if (next.augment && n < o.maxRounds) {
                rs.phase = "augment";
                store.set("augment", `round ${n}: ${items.filter((i) => i.kind !== "open" && i.score < passScore).length} answers failed; writing new questions for those facts`);
                const failed = items.filter((i) => i.kind !== "open" && i.score < passScore);
                const added = await augment(o, agents, failed, units, trainQs(), valid.map((v) => v.messages.find((m) => m.role === "user").content), extraPath, n, log);
                rs.analysis.added = added;
                store.event("augmented", { round: n, added });
            }
            writeFileSync(join(dir, "next_hyper.json"), JSON.stringify(next.hyper));
            hyper = { ...next.hyper };
            rs.phase = "done";
            rs.finishedAt = new Date().toISOString();
            store.save();
        }
        S.status = "done";
        S.message = `round limit reached; best held-out pass ${Math.round((S.best?.validPass ?? 0) * 100)}% (round ${S.best?.round})`;
        store.set("done", S.message);
        return S;
    }
    catch (e) {
        S.status = "error";
        S.error = String(e?.message ?? e);
        S.message = S.error;
        store.event("error", { message: S.error });
        store.save();
        log(`error: ${S.error}`);
        throw e;
    }
    finally {
        kill();
    }
}
export function readState(dir) { const p = join(resolve(dir), "state.json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; }
export function listRounds(dir) { const r = join(resolve(dir), "rounds"); return existsSync(r) ? readdirSync(r).map((x) => Number(x.slice(1))).filter(Number.isFinite).sort((a, b) => a - b) : []; }
