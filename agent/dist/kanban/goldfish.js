/**
 * Goldfish review of a board, its epics and its cards, after Google's Elephant-Goldfish Model (EGM, Apache-2.0,
 * github.com/google/elephant-goldfish-model, vendored read-only in ../vendor/elephant-goldfish-model).
 *
 * The "elephant" (the design run and the board) holds all the context. Each "goldfish" reviewer is a separate model call that
 * sees only the document under review and the source it points at, with no earlier conversation, so unstated assumptions and
 * gaps show. The reviewer personas and document standards are EGM's own files, loaded at run time, not paraphrased.
 *   card  → implementation readiness (the zero-decision rule) + codebase details (fit with the code that exists)
 *   epic  → design critic + structural (feature spec standard), over the epic's goal and its cards
 *   board → zoom out (simplicity, duplicates, missing reuse, order), over every epic and card
 * Findings are Blocker / Major / Nit. They go to a report, and to a comment on each card. With resolve, the elephant
 * (one call with the card, the findings and the spec) classifies each finding as EGM's resolve step does (PROPOSE FIX,
 * CONTEST, ESCALATE, DECLINE) and proposes the card's new acceptance, test cases, files and check; apply writes the fixes.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { repairJson } from "../util/jsonrepair.js";
const HERE = dirname(fileURLToPath(import.meta.url));
/** The vendored EGM checkout: config kanban.egm_path, else <harness repo>/vendor/elephant-goldfish-model. */
export function egmRoot(configured) {
    const cands = [configured, resolve(HERE, "..", "..", "..", "vendor", "elephant-goldfish-model"), resolve(process.cwd(), "vendor", "elephant-goldfish-model")].filter(Boolean);
    const hit = cands.find((p) => existsSync(join(p, "agents")) && existsSync(join(p, "resources", "document_standards")));
    if (!hit)
        throw new Error(`Elephant-Goldfish Model not found (looked in ${cands.join(", ")}). Clone it read-only: git clone --depth 1 https://github.com/google/elephant-goldfish-model ${cands[1]}`);
    return hit;
}
const stripFront = (t) => t.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
export function loadEgm(root) {
    const persona = (f) => stripFront(readFileSync(join(root, "agents", `${f}.md`), "utf8"));
    const standard = (f) => stripFront(readFileSync(join(root, "resources", "document_standards", `${f}.md`), "utf8"));
    return { persona, standard };
}
const cut = (s, n) => (s.length > n ? s.slice(0, n) + "\n…(cut)" : s);
const list = (xs) => (xs?.length ? xs.map((x) => `- ${x}`).join("\n") : "(none)");
/** A card as the document a goldfish reads: everything the builder gets, nothing from the design conversation. */
export function cardDocument(c) {
    return [`# ${c.key ?? c.id}: ${c.title}`, "", c.body ?? "", "", "## Acceptance criteria", list(c.acceptance), "", "## Test cases", list(c.test_cases),
        "", "## Check command", c.test_cmd ? `\`${c.test_cmd}\`` : "(none)", "", "## Files", list(c.files)].join("\n");
}
/** What the card points at: files that already exist (the code a fresh reader must fit), the cards it builds on, a file list. */
function cardContext(cwd, c, byId, budget) {
    const parts = [];
    const deps = (c.depends_on ?? []).map((d) => byId.get(d)).filter(Boolean);
    if (deps.length)
        parts.push("## Cards this one builds on (already planned or done)\n" + deps.map((d) => `- ${d.key} [${d.status}] ${d.title}: ${d.summary ?? ""} Files: ${(d.files ?? []).join(", ")}`).join("\n"));
    const tree = [];
    const walk = (dir, depth) => {
        if (depth > 3 || tree.length > 150)
            return;
        let ents = [];
        try {
            ents = readdirSync(join(cwd, dir));
        }
        catch {
            return;
        }
        for (const e of ents.sort()) {
            if (/^(\.|node_modules|data$)/.test(e))
                continue;
            const p = dir ? `${dir}/${e}` : e;
            try {
                if (statSync(join(cwd, p)).isDirectory())
                    walk(p, depth + 1);
                else
                    tree.push(p);
            }
            catch { /* gone */ }
        }
    };
    walk("", 0);
    if (tree.length)
        parts.push("## Project files now\n" + tree.join("\n"));
    let left = budget - parts.join("\n").length;
    for (const f of c.files ?? []) {
        const p = join(cwd, f);
        if (!existsSync(p) || left < 800)
            continue;
        try {
            const t = readFileSync(p, "utf8");
            const piece = `## Existing file ${f}\n\`\`\`\n${cut(t, Math.min(6000, left - 200))}\n\`\`\``;
            parts.push(piece);
            left -= piece.length;
        }
        catch { /* binary */ }
    }
    // the spec the card cites: its paragraphs that share words with the card title
    if (c.spec && left > 1500) {
        try {
            const spec = readFileSync(resolve(cwd, c.spec), "utf8");
            const words = new Set(c.title.toLowerCase().match(/[a-z]{4,}/g) ?? []);
            const paras = spec.split(/\n\s*\n/).map((p) => ({ p, n: (p.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => words.has(w)).length })).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 8).map((x) => x.p);
            if (paras.length)
                parts.push(`## Spec excerpts (${c.spec})\n` + cut(paras.join("\n\n"), left - 200));
        }
        catch { /* no spec */ }
    }
    return parts.join("\n\n");
}
const JSON_ASK = 'Reply with JSON only: {"findings": [{"severity": "Blocker|Major|Nit", "scope": "which part (section, file, step, card key)", "finding": "what is wrong or missing, concretely", "guidance": "what to change"}]}. At most 8 findings, the most important first; an empty list when the document meets the standard. Never praise.';
function parseFindings(raw, persona, target) {
    // a reply that is not the asked JSON is a failed review, never "no findings" (it hid failures in the first DineFlow run)
    let j;
    try {
        j = repairJson(raw);
    }
    catch {
        j = undefined;
    }
    if (!Array.isArray(j?.findings) && !Array.isArray(j))
        throw new Error(`reviewer reply was not the findings JSON (started: ${raw.replace(/\s+/g, " ").slice(0, 120) || "empty"})`);
    const xs = Array.isArray(j?.findings) ? j.findings : j;
    return xs.map((f) => ({ severity: (["Blocker", "Major", "Nit"].includes(f?.severity) ? f.severity : "Major"), persona, target, scope: String(f?.scope ?? ""), finding: String(f?.finding ?? "").trim(), guidance: String(f?.guidance ?? "").trim() }))
        .filter((f) => f.finding);
}
async function review(chat, egm, persona, standard, target, doc, context) {
    const system = `${egm.persona(persona)}\n\n---\n\nMode: REVIEW${standard ? `\n\n# Target Standard (${standard})\n\n${egm.standard(standard)}` : ""}\n\n${JSON_ASK}`;
    const user = `TARGET DOCUMENT (${target}):\n\n${doc}\n\n---\n\nGOLDFISH CONTEXT (the source this document points at; you have no other history):\n\n${context || "(none)"}\n\n${JSON_ASK}`;
    return parseFindings(await chat(system, user, 3000), persona.replace(/_/g, "-"), target);
}
const RANK = { Blocker: 0, Major: 1, Nit: 2 };
const ICON = { Blocker: "🔴", Major: "🟡", Nit: "🟢" };
/** The elephant's resolve step for one card: classify each finding, propose the card's fixed fields. */
async function resolveCard(chat, c, fs, context) {
    const system = "You are the Elephant: you hold this card's context and decide how to resolve the Goldfish reviewers' findings. For each finding choose PROPOSE FIX (it is right and fixable in the card), CONTEST (it is wrong; say why), ESCALATE (only the owner can decide), or DECLINE (out of scope for this card). Then give the card's revised acceptance criteria, test cases, file list and check command with every PROPOSE FIX applied (omit a field you do not change). Keep the project's stack and paths. Reply with JSON only: {\"decisions\": [{\"finding\": \"short quote\", \"action\": \"PROPOSE FIX|CONTEST|ESCALATE|DECLINE\", \"reason\": \"one line\"}], \"acceptance\": [\"…\"], \"test_cases\": [\"…\"], \"files\": [\"…\"], \"test_cmd\": \"…\"}";
    const user = `CARD:\n${cardDocument(c)}\n\nFINDINGS:\n${fs.map((f, i) => `${i + 1}. [${f.severity}] (${f.persona}) ${f.scope}: ${f.finding} — ${f.guidance}`).join("\n")}\n\nCONTEXT:\n${cut(context, 12000)}`;
    let j = {};
    try {
        j = repairJson(await chat(system, user, 3500)) ?? {};
    }
    catch { /* keep empty */ }
    const patch = {};
    const strs = (x) => (Array.isArray(x) ? x.map(String).filter(Boolean) : undefined);
    if (strs(j.acceptance)?.length)
        patch.acceptance = strs(j.acceptance);
    if (strs(j.test_cases)?.length)
        patch.test_cases = strs(j.test_cases);
    if (strs(j.files)?.length)
        patch.files = strs(j.files);
    if (typeof j.test_cmd === "string" && j.test_cmd.trim())
        patch.test_cmd = j.test_cmd.trim();
    const decisions = (Array.isArray(j.decisions) ? j.decisions : []).map((d) => ({ finding: String(d?.finding ?? ""), action: String(d?.action ?? ""), reason: String(d?.reason ?? "") }));
    return { key: c.key ?? c.id, decisions, ...(Object.keys(patch).length ? { patch } : {}), applied: false };
}
export async function goldfishReview(rt, o = {}, chatIn) {
    const K = rt.kanban;
    const board = o.board ? K.boards.get(o.board) : K.boards.active();
    if (!board)
        throw new Error(`no board ${o.board}`);
    const egm = loadEgm(egmRoot(o.egmPath ?? rt.cfg.data.kanban.egm_path));
    const prov = rt.providerFor("");
    const chat = chatIn ?? (async (system, user, maxTokens) => {
        const r = await prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], maxTokens, temperature: 0.2, json: true, stream: true, tier: "strong", signal: o.signal });
        return r.content ?? "";
    });
    const say = o.onProgress ?? (() => { });
    const all = K.list(undefined, board.id);
    const byId = new Map(all.flatMap((c) => [[c.id, c], [c.key ?? "", c]]));
    const epics = all.filter((c) => c.type === "epic");
    const ofEpic = (e) => all.filter((c) => c.type !== "epic" && (c.parent === e.key || c.parent === e.id));
    const open = (c) => o.includeDone || !["done", "running"].includes(c.status);
    let cards = all.filter((c) => c.type !== "epic" && open(c));
    if (o.card)
        cards = cards.filter((c) => c.key === o.card || c.id === o.card);
    if (o.epic) {
        const e = byId.get(o.epic);
        cards = cards.filter((c) => c.parent === e?.key || c.parent === e?.id);
    }
    if (o.max)
        cards = cards.slice(0, o.max);
    const scopes = new Set(o.scopes ?? (o.card ? ["cards"] : o.epic ? ["cards", "epics"] : ["board", "epics", "cards"]));
    const cwdOf = (c) => c.cwd ?? rt.cwd ?? process.cwd();
    const findings = [];
    const failed = [];
    let reviewed = 0;
    const run = async (label, f) => { try {
        const xs = await f();
        findings.push(...xs);
        reviewed++;
        say(`${label}: ${xs.length} finding(s)`);
    }
    catch (e) {
        failed.push(`${label}: ${e?.message ?? e}`);
        say(`${label}: failed (${e?.message ?? e})`);
    } };
    if (scopes.has("board") && !o.card && !o.epic) {
        const doc = `# Board ${board.name}\n\n` + epics.map((e) => `## ${e.key} ${e.title}\n${e.summary ?? e.body?.slice(0, 300) ?? ""}\n` + ofEpic(e).map((c) => `- ${c.key} [${c.status}] ${c.title} — ${c.summary ?? ""} (files: ${(c.files ?? []).join(", ")})`).join("\n")).join("\n\n");
        const cwd = all[0] ? cwdOf(all[0]) : process.cwd();
        await run(`board ${board.name} / zoom-out`, () => review(chat, egm, "zoom_out", "zoom-out-standard", `board ${board.name}`, cut(doc, 22000), cardContext(cwd, { ...all[0], files: [], depends_on: [], title: board.name }, byId, 6000)));
    }
    if (scopes.has("epics") && !o.card) {
        for (const e of o.epic ? epics.filter((x) => x.key === o.epic || x.id === o.epic) : epics) {
            const doc = `# ${e.key} ${e.title}\n\n${e.body ?? e.summary ?? ""}\n\n## Cards\n` + ofEpic(e).map((c) => `### ${c.key} [${c.status}] ${c.title}\n${c.summary ?? ""}\nAcceptance:\n${list(c.acceptance)}\nCheck: ${c.test_cmd ?? "(none)"}`).join("\n\n");
            for (const [persona, std] of [["design_critic", "feature-spec-standard"], ["structural", "feature-spec-standard"]])
                await run(`${e.key} / ${persona}`, () => review(chat, egm, persona, std, `epic ${e.key}`, cut(doc, 20000), ""));
        }
    }
    if (scopes.has("cards")) {
        // reviews are independent: a few at a time (a remote model takes minutes per call; kanban.goldfish_parallel, default 3)
        const jobs = cards.flatMap((c) => { const ctx = cardContext(cwdOf(c), c, byId, 14000); return [["implementation_readiness", "implementation-readiness-standard"], ["codebase_details", "implementation-readiness-standard"]].map(([persona, std]) => () => run(`${c.key} / ${persona}`, () => review(chat, egm, persona, std, c.key ?? c.id, cardDocument(c), ctx))); });
        const par = Math.max(1, Number(rt.cfg.data.kanban.goldfish_parallel ?? 3));
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(par, jobs.length) }, async () => { while (next < jobs.length)
            await jobs[next++](); }));
    }
    // comments on the cards (Blocker and Major only), then the resolve step
    const resolutions = [];
    for (const c of cards) {
        const mine = findings.filter((f) => f.target === (c.key ?? c.id) && f.severity !== "Nit").sort((a, b) => RANK[a.severity] - RANK[b.severity]);
        if (!mine.length)
            continue;
        K.comment(c.id, `Goldfish review (Elephant-Goldfish Model, fresh reviewers with no earlier context):\n${mine.map((f) => `- ${ICON[f.severity]} ${f.severity} (${f.persona}) ${f.scope}: ${f.finding} → ${f.guidance}`).join("\n")}`, "system");
        if (o.resolve || o.apply) {
            const r = await resolveCard(chat, c, mine, cardContext(cwdOf(c), c, byId, 10000));
            if (o.apply && r.patch && !["running", "done"].includes(K.get(c.id)?.status ?? "")) {
                const fixes = r.decisions.filter((d) => /PROPOSE FIX/i.test(d.action));
                K.update(c.id, { ...r.patch, body: `${c.body ?? ""}\n\nGOLDFISH REVIEW CHANGES\n${fixes.map((d) => `- ${d.finding}: ${d.reason}`).join("\n") || "- fields updated from the review"}` }, { by: "user", reason: "goldfish review resolve" });
                r.applied = true;
            }
            resolutions.push(r);
            say(`${c.key}: resolve ${r.decisions.length} decision(s)${r.applied ? ", applied" : ""}`);
        }
    }
    const sorted = [...findings].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
    const count = (s) => findings.filter((f) => f.severity === s).length;
    const lines = [
        `# Goldfish review: ${board.name}`, "",
        `${new Date().toISOString()} · reviewers: EGM zoom-out (board), design-critic + structural (epics), implementation-readiness + codebase-details (cards) · ${reviewed} review(s) · 🔴 ${count("Blocker")} · 🟡 ${count("Major")} · 🟢 ${count("Nit")}${failed.length ? ` · ${failed.length} failed` : ""}`, "",
        "## Action items (most severe first)", "",
        ...sorted.map((f, i) => `${i + 1}. ${ICON[f.severity]} **${f.target}** (${f.persona}) ${f.scope ? `_${f.scope}_ — ` : ""}${f.finding}\n   → ${f.guidance}`),
        ...(resolutions.length ? ["", "## Resolve step (Elephant)", "", ...resolutions.flatMap((r) => [`### ${r.key}${r.applied ? " (applied)" : ""}`, ...r.decisions.map((d) => `- ${d.action}: ${d.finding} — ${d.reason}`), ...(r.patch && !r.applied ? ["Proposed fields: " + "```json\n" + JSON.stringify(r.patch, null, 1) + "\n```"] : [])])] : []),
        ...(failed.length ? ["", "## Reviews that failed", ...failed.map((f) => `- ${f}`)] : []),
        "", "Reviewer personas and standards: Google Elephant-Goldfish Model (Apache-2.0), github.com/google/elephant-goldfish-model.",
    ];
    const dir = join(all[0] ? cwdOf(all[0]) : process.cwd(), ".stitap", "goldfish");
    mkdirSync(dir, { recursive: true });
    const report = join(dir, `${board.name.replace(/[^\w.-]+/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`);
    writeFileSync(report, lines.join("\n") + "\n");
    return { board: board.name, report, findings: sorted, reviewed, resolutions, failed };
}
