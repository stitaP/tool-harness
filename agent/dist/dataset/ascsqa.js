/**
 * dataset ascs-qa: two datasets for the ASCS APIs, from registry.json (made by sourcemind/scripts/parse_ascs.py).
 *  knowledge/  closed-book questions about each API, built like the configuration-parameter set:
 *              exact angles (purpose, which API, mandatory parameters, defaults, actions, read/write, response root) are programmatic,
 *              agents write explanations, goal questions that do not name the API, and response questions; a second agent checks them.
 *              One angle per API is held out.
 *  practical/  tasks in plain words -> the right API and a complete request:
 *              single requests, confusable-pair choices, and series of APIs sent in ONE message (SOAP envelope, several requests in order).
 *              Every request is parsed and checked against the registry (known API, known attributes, mandatory ones present),
 *              then a second agent checks it against the guide text. Some tasks per API and some sequences are held out.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, parseJson, readResults } from "./qa.js";
export const hashN = (s) => { let h = 2166136261; for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
} return (h >>> 0) / 4294967296; };
export const list = (xs) => (xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
const NS = "http://xxxxworldwide.com/ascs/4.9";
export const envelope = (body) => `<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope" env:encodingStyle="http://www.w3.org/2003/05/soap-encoding" xmlns:ascs="${NS}">\n  <env:Header>\n    <ascs:SessionID env:role="http://www.w3.org/2003/05/soap-envelope/role/next" env:mustUnderstand="true">[SESSIONID]</ascs:SessionID>\n  </env:Header>\n  <env:Body>\n${body.split("\n").map((l) => "    " + l).join("\n")}\n  </env:Body>\n</env:Envelope>`;
function parseXml(src) {
    const s = src.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "").replace(/<!--[\s\S]*?-->/g, "");
    const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
    const root = { name: "#", attrs: [], kids: [] };
    const stack = [root];
    let last = 0, m;
    const between = (a, b) => /[<>]/.test(s.slice(a, b));
    while ((m = re.exec(s))) {
        if (between(last, m.index))
            return `stray markup near "${s.slice(last, last + 40).trim()}"`;
        last = m.index + m[0].length;
        if (m[1]) {
            const top = stack.pop();
            if (!stack.length || top.name !== m[2])
                return `closing tag ${m[2]} does not match ${top.name}`;
            continue;
        }
        const node = { name: m[2], attrs: [...m[3].matchAll(/([\w:.-]+)\s*=/g)].map((x) => x[1]), kids: [] };
        stack[stack.length - 1].kids.push(node);
        if (!m[4])
            stack.push(node);
    }
    if (between(last, s.length))
        return "stray markup at the end";
    if (stack.length !== 1)
        return `unclosed element ${stack[stack.length - 1].name}`;
    return root.kids;
}
const walk = (ns, f, d = 0) => { for (const n of ns) {
    f(n, d);
    walk(n.kids, f, d + 1);
} };
export function makeChecker(A, byName) {
    // vocabulary of an API: every word that appears in its section, so an invented attribute is caught
    const vocab = new Map();
    for (const a of A)
        vocab.set(a.name, new Set([...(a.text + " " + a.examples.map((e) => e.request).join(" ") + " " + a.params.map((p) => p.name).join(" ")).matchAll(/[A-Za-z][A-Za-z0-9_]*/g)].map((m) => m[0])));
    const allWords = new Set();
    for (const v of vocab.values())
        for (const w of v)
            allWords.add(w);
    const camel = (s) => (s.match(/\b[a-z]+(?:[A-Z][a-z0-9]+)+\b/g) ?? []);
    // ---- request checker (used for every request that goes into the practical set)
    function checkRequest(api, xml, requireRoot = true) {
        const t = parseXml(xml.trim());
        if (typeof t === "string")
            return t;
        const nodes = [];
        walk(t, (n) => nodes.push(n));
        const tops = t.filter((n) => n.name.startsWith("ascs:"));
        if (!tops.length)
            return "no ascs: request element";
        if (requireRoot && !tops.some((n) => n.name === "ascs:" + api))
            return `root is not ascs:${api}`;
        for (const top of tops) {
            const nm = top.name.slice(5), a = byName.get(nm);
            if (!a)
                return `unknown API ${nm}`;
            const v = vocab.get(nm);
            const sub = [];
            walk([top], (n) => sub.push(n));
            for (const n of sub) {
                const base = n.name.replace(/^ascs:/, "");
                if (!v.has(base))
                    return `element ${base} is not in the ${nm} section`;
                for (const at of n.attrs)
                    if (!v.has(at) && at !== "xmlns")
                        return `attribute ${at} is not in the ${nm} section`;
            }
            for (const p of a.params)
                if (p.mandatory && p.node.startsWith("attr") && !top.attrs.includes(p.name) && !sub.slice(1).some((n) => n.attrs.includes(p.name)))
                    return `mandatory ${p.name} missing in ${nm}`;
            for (const p of a.params)
                if (p.mandatory && p.node === "element" && !sub.some((n) => n.name === p.name))
                    return `mandatory element ${p.name} missing in ${nm}`;
        }
        return null;
    }
    const bad = (s) => /\.\.\.|\[[A-Z_ ]+\](?!<)|\bxxx\b|TODO|<!--/i.test(s.replace("[SESSIONID]", ""));
    return { vocab, allWords, camel, checkRequest, bad };
}
export async function buildAscsQA(cfg, o) {
    const cache = join(o.outDir, "cache");
    mkdirSync(cache, { recursive: true });
    const get = (k) => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const put = (k, v) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
    const A = JSON.parse(readFileSync(o.registry, "utf8")).apis;
    const byName = new Map(A.map((a) => [a.name, a]));
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const rot = (i, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);
    const { vocab, allWords, camel, checkRequest, bad } = makeChecker(A, byName);
    const verbs = /^(get|modify|set|change|delete|create|open|close|flush|init|load|save|process|pause|release|refresh|export|import|invoke|execute|cancel|coalesce|copy|determine|scan|reenter|drill)/;
    const rec = (a, maxText = 0) => `API ${a.name}\nDESCRIPTION: ${a.description.slice(0, 500)}\nPARAMETERS: ${a.params.slice(0, 14).map((p) => `${p.name}${p.mandatory ? "*" : ""} (${p.type}, ${p.node || "?"}, default ${p.default || "N/A"}) ${p.description.slice(0, 90)}`).join("; ") || "(see examples)"}\nEXAMPLE REQUESTS:\n${a.examples.slice(0, 2).map((e) => e.request.slice(0, 1000)).join("\n---\n") || "(none)"}${a.examples[0]?.response ? `\nEXAMPLE RESPONSE:\n${a.examples[0].response.slice(0, 500)}` : ""}${maxText ? `\nGUIDE TEXT: ${a.text.slice(0, maxText)}` : ""}`;
    const K = [], add = (a, angle, qs, answer) => K.push({ id: `${a.name}_${angle}`, apis: [a.name], angle, qs, answer, skill: "ascs_api" });
    const firstSentence = (d) => (d.match(/^.*?[.!](?=\s|$)/)?.[0] ?? d).trim();
    for (const a of A) {
        const d = firstSentence(a.description);
        const act = [...new Set(a.examples.flatMap((e) => [...e.request.matchAll(/\baction="(\w+)"/g)].map((m) => m[1])))];
        const mand = a.params.filter((p) => p.mandatory).map((p) => p.name);
        if (d.length > 40 && d.length < 420 && d.toLowerCase().startsWith(a.name.toLowerCase())) {
            add(a, "purpose", [`What does the ASCS ${a.name} request do?`, `Explain the purpose of the ${a.name} API.`, `When would I send ${a.name} to AS?`], d);
            const goal = d.replace(new RegExp("^" + a.name + "\\s+(request\\s+)?(is used to\\s+)?", "i"), "").replace(/\.$/, "");
            if (goal.length > 20)
                add(a, "choose", [`Which ASCS API request ${/^(returns|gets|retrieves|lists)/i.test(goal) ? "" : "is used to "}${goal}?`, `I need an ASCS request that ${goal.replace(/^(returns|gets|retrieves|lists)\b/i, (m) => m.slice(0, -1).toLowerCase())}. Which API is that?`], `Use the ${a.name} request. ${d}`);
        }
        if (mand.length)
            add(a, "mandatory", [`Which parameters are mandatory in the ${a.name} request?`, `What must I always supply when I send ${a.name}?`], `${a.name} requires ${list(mand)}.`);
        for (const p of a.params.filter((x) => x.default && x.default !== "N/A" && x.default.length < 30 && x.type !== "").slice(0, 2))
            add(a, "default_" + p.name, [`What is the default value of ${p.name} in the ${a.name} request?`, `If I leave out ${p.name} in ${a.name}, what does AS assume?`], `In the ${a.name} request, ${p.name} (${p.type}, ${p.node === "element" ? "element" : "attribute"}) defaults to ${p.default}.`);
        if (act.length > 1)
            add(a, "actions", [`Which actions does ${a.name} support?`, `What values can the action attribute of ${a.name} take?`], `${a.name} supports the actions ${list(act)}.`);
        const root = a.examples[0]?.response?.match(/<ascs:([A-Za-z]+Response)\b/)?.[1];
        if (root)
            add(a, "response", [`What is the root element of the ${a.name} response?`, `What do I get back from the ${a.name} request, as an element name?`], `The ${a.name} request returns an ascs:${root} element.`);
        const rw = /^(get)/.test(a.name) ? "read" : /^(modify|set|change|delete|create|flush|init|load|save|process|pause|release|refresh|import|invoke|execute|cancel|coalesce|copy|reenter)/.test(a.name) ? "write" : "";
        if (rw === "read")
            add(a, "readwrite", [`Does ${a.name} change anything in AS?`, `Is the ${a.name} request read-only?`], `${a.name} is a read request: it returns information from AS and does not change the model or the server by itself.`);
        else if (rw === "write" && /^(modify|set|change)/.test(a.name))
            add(a, "readwrite", [`Does ${a.name} change anything in AS?`, `Is the ${a.name} request read-only?`], `No. ${a.name} is a change request: it modifies what it names in AS, so it needs sufficient rights.`);
    }
    o.log(`${K.length} exact knowledge items`);
    // agent angles: explain, goal, response (batches of 4)
    const KB = 4, rich = A.filter((a) => a.description.length > 40), tK = [];
    for (let i = 0; i < rich.length; i += KB) {
        const batch = rich.slice(i, i + KB), key = `kx_${i}`;
        if (get(key))
            continue;
        tK.push({ key, kind: "gen", allowed: rot(i / KB), run: async (a) => {
                const system = `You write training questions for developers about the ASCS API of AnalyticServer (AS), using ONLY the given API records. For EACH API write: (1) "explain": two differently worded questions asking how the API works, and an "explainAnswer" of 250-600 characters stating what it does, its mandatory parameters, and one key behaviour from the guide text; (2) "goal": two questions in which a developer describes what they want to achieve in plain words WITHOUT naming the API (and without any camelCase word), where this API is the right one, and a "goalAnswer" of 120-300 characters that names the API and says why; (3) "usage": two questions about how to fill one specific parameter or attribute of the API (name it) and a "usageAnswer" of 120-300 characters taken from the records. Never invent attributes, values or behaviours. Reply with ONLY JSON: {"results":[{"name":"api","explain":["q1","q2"],"explainAnswer":"...","goal":["q1","q2"],"goalAnswer":"...","usage":["q1","q2"],"usageAnswer":"..."}]}`;
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: batch.map((x) => rec(x, 1800)).join("\n\n=====\n") }], temperature: 0.4, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no explanations parsed");
                put(key, { writer: a.name, res });
            } });
    }
    const P = [];
    const withEx = A.filter((a) => a.examples.length && !/^(openSession)$/.test(a.name) || a.name === "openSession");
    const tS = [];
    const SB = 3;
    for (let i = 0; i < withEx.length; i += SB) {
        const batch = withEx.slice(i, i + SB), key = `ps_${i}`;
        if (get(key))
            continue;
        tS.push({ key, kind: "gen", allowed: rot(i / SB, 1), run: async (a) => {
                const system = `You write practical tasks for ASCS (AnalyticServer SOAP) developers. For EACH API record write 3 different realistic tasks: "task" is a request in plain words from a developer or analyst with concrete values (model, dimension, member, user names; reuse names from the examples when they fit) that must NOT contain the API name; "alt" is the same task worded differently; "request" is the complete correct ASCS request for the API (the element that goes inside env:Body, e.g. <ascs:getMembers .../>), using only attributes, elements and values that appear in the record; "why" is one or two sentences saying why this API is the right one and what the request does. The three tasks of one API must use different parameters or options. No placeholders, no "...". Reply with ONLY JSON: {"results":[{"api":"name","tasks":[{"task":"...","alt":"...","request":"<ascs:...>","why":"..."}]}]}`;
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: batch.map((x) => rec(x, 1200)).join("\n\n=====\n") }], temperature: 0.5, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no tasks parsed");
                put(key, { writer: a.name, res });
            } });
    }
    // confusable pairs: same noun, different verb, or same verb and first noun
    const split = (n) => { const m = n.match(/^([a-z]+)([A-Z].*)$/); return m ? { v: m[1], noun: m[2] } : { v: n, noun: "" }; };
    const pairs = [];
    const seen = new Set();
    for (const a of A) {
        if (!a.examples.length)
            continue;
        const sa = split(a.name);
        const cands = A.filter((b) => b !== a && b.examples.length && ((split(b.name).noun === sa.noun && sa.noun && split(b.name).v !== sa.v) || (split(b.name).v === sa.v && b.name.slice(0, sa.v.length + 5) === a.name.slice(0, sa.v.length + 5) && b.name !== a.name)));
        for (const b of cands.sort((x, y) => hashN("p" + a.name + x.name) - hashN("p" + a.name + y.name)).slice(0, 2)) {
            const k = [a.name, b.name].sort().join("|");
            if (!seen.has(k)) {
                seen.add(k);
                pairs.push(hashN("q" + k) < 0.5 ? [a, b] : [b, a]);
            }
        }
    }
    pairs.sort((x, y) => hashN("o" + x[0].name + x[1].name) - hashN("o" + y[0].name + y[1].name));
    pairs.length = Math.min(pairs.length, o.pairs);
    const tP = [];
    const PB = 3;
    for (let i = 0; i < pairs.length; i += PB) {
        const batch = pairs.slice(i, i + PB), key = `pp_${i}`;
        if (get(key))
            continue;
        tP.push({ key, kind: "gen", allowed: rot(i / PB, 2), run: async (a) => {
                const system = `You write API-choice tasks for ASCS (AnalyticServer SOAP) developers. For EACH pair of similar APIs (A and B) write ONE task in plain words (no API names) whose correct answer is API A, not B, plus "alt" (same task, different wording), "request" (the complete correct request for A, only attributes, elements and values from A's record), "why" (1-2 sentences why A fits), and "notB" (one sentence saying what B does instead and why it does not fit). Only facts from the records. Reply with ONLY JSON: {"results":[{"api":"A","other":"B","task":"...","alt":"...","request":"<ascs:...>","why":"...","notB":"..."}]}`;
                const user = batch.map(([x, y], k) => `PAIR ${k}\n--- A ---\n${rec(x, 900)}\n--- B ---\n${rec(y, 500)}`).join("\n\n=====\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.5, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no choices parsed");
                put(key, { writer: a.name, res, pairs: batch.map(([x, y]) => [x.name, y.name]) });
            } });
    }
    // sequences: several APIs in ONE message. Candidate sets share a noun (Model, Dimension, Member, ...) so the order makes sense.
    const nounOf = (n) => { const w = split(n).noun; return w.replace(/(s|Properties|Summary|Statistics|Status)$/, "") || n; };
    const clusters = new Map();
    for (const a of A)
        if (a.examples.length && a.name !== "openSession") {
            const nn = nounOf(a.name).slice(0, 9);
            (clusters.get(nn) ?? clusters.set(nn, []).get(nn)).push(a);
        }
    const usable = [...clusters.values()].filter((c) => c.length >= 3), combos = [];
    let guard = 0;
    while (combos.length < o.sequences && usable.length && guard++ < o.sequences * 20) {
        const c = usable[guard % usable.length], k = 3 + Math.floor(hashN("k" + guard) * 2);
        const pickd = [...c].sort((x, y) => hashN("m" + guard + x.name) - hashN("m" + guard + y.name)).slice(0, Math.min(k, c.length));
        const key = pickd.map((x) => x.name).sort().join("|");
        if (!combos.some((cc) => cc.map((x) => x.name).sort().join("|") === key))
            combos.push(pickd);
    }
    const tQ = [];
    const QB = 2;
    for (let i = 0; i < combos.length; i += QB) {
        const batch = combos.slice(i, i + QB), key = `pq_${i}`;
        if (get(key))
            continue;
        tQ.push({ key, kind: "gen", allowed: rot(i / QB, 3), run: async (a) => {
                const system = `You write multi-step tasks for ASCS (AnalyticServer SOAP) developers. For EACH group of API records write 2 tasks in which one developer message asks for 2-4 things that need DIFFERENT APIs from the group, answered by ONE message with several requests in the right order (e.g. create something before changing it, look up before using the result, delete last). "task": the message in plain words with concrete names and values (no API names); "alt": the same, worded differently; "apis": the API names in the order they are sent; "requests": the ASCS request elements in that order (only attributes, elements and values from the records); "why": 2-3 sentences explaining the order and why each API is used. The session is already open (the envelope carries the SessionID), so never include openSession; you may end with closeSession only if that API record is present. Reply with ONLY JSON: {"results":[{"tasks":[{"task":"...","alt":"...","apis":["a","b"],"requests":["<ascs:a .../>","<ascs:b .../>"],"why":"..."}]}]}`;
                const user = batch.map((g, k) => `GROUP ${k}\n${g.map((x) => rec(x, 700)).join("\n---\n")}`).join("\n\n=====\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.5, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no sequences parsed");
                put(key, { writer: a.name, res, groups: batch.map((g) => g.map((x) => x.name)) });
            } });
    }
    o.log(`${tK.length} knowledge batches, ${tS.length} single-task batches, ${tP.length} pair batches, ${tQ.length} sequence batches`);
    const all = [...tK, ...tS, ...tP, ...tQ];
    if (all.length)
        await runTasks(agents, all, 2, o.log);
    // ---- collect, check
    const rej = {};
    const rj = (k) => (rej[k] = (rej[k] ?? 0) + 1);
    const tokensOk = (s) => camel(s).every((w) => byName.has(w) || allWords.has(w));
    for (let i = 0; i < rich.length; i += KB) {
        const c = get(`kx_${i}`);
        if (!c)
            continue;
        for (const x of c.res) {
            const a = byName.get(String(x.name ?? ""));
            if (!a)
                continue;
            const ea = String(x.explainAnswer ?? "").trim(), ga = String(x.goalAnswer ?? "").trim(), ua = String(x.usageAnswer ?? "").trim();
            const eq = (Array.isArray(x.explain) ? x.explain : []).map(String).filter((q) => q.length > 14 && q.includes(a.name));
            const gq = (Array.isArray(x.goal) ? x.goal : []).map(String).filter((q) => q.length > 14 && !camel(q).some((w) => byName.has(w)));
            const uq = (Array.isArray(x.usage) ? x.usage : []).map(String).filter((q) => q.length > 14 && q.includes(a.name));
            if (eq.length && ea.length >= 120 && ea.includes(a.name) && tokensOk(ea))
                K.push({ id: `${a.name}_explain`, apis: [a.name], angle: "explain", qs: eq, answer: ea, skill: "ascs_api", alt: c.writer });
            else
                rj("k_explain");
            if (gq.length && ga.includes(a.name) && ga.length >= 40 && tokensOk(ga))
                K.push({ id: `${a.name}_goal`, apis: [a.name], angle: "goal", qs: gq, answer: ga, skill: "ascs_api", alt: c.writer });
            else
                rj("k_goal");
            if (uq.length && ua.length >= 40 && tokensOk(ua))
                K.push({ id: `${a.name}_usage`, apis: [a.name], angle: "usage", qs: uq, answer: ua, skill: "ascs_api", alt: c.writer });
            else
                rj("k_usage");
        }
    }
    const fmt = (why, xml, full) => `${why.trim()}\n\n\`\`\`xml\n${full ? envelope(xml) : xml.trim()}\n\`\`\``;
    const nameFree = (q) => !camel(q).some((w) => byName.has(w));
    for (let i = 0; i < withEx.length; i += SB) {
        const c = get(`ps_${i}`);
        if (!c)
            continue;
        for (const x of c.res) {
            const a = byName.get(String(x.api ?? ""));
            if (!a || !Array.isArray(x.tasks))
                continue;
            let n = 0;
            for (const t of x.tasks) {
                const req = String(t.request ?? "").trim(), q = String(t.task ?? "").trim(), alt = String(t.alt ?? "").trim(), why = String(t.why ?? "").trim();
                const err = q.length < 20 || !nameFree(q) || !nameFree(alt) || why.length < 30 || bad(req) ? "form" : checkRequest(a.name, req);
                if (err) {
                    rj("p_single");
                    continue;
                }
                P.push({ id: `${a.name}_task${n++}`, apis: [a.name], angle: "single", q, alt, answer: `Use ${a.name}. ${fmt(why, req, false)}`, skill: "ascs_practical", writer: c.writer });
            }
        }
    }
    for (let i = 0; i < pairs.length; i += PB) {
        const c = get(`pp_${i}`);
        if (!c)
            continue;
        for (const x of c.res) {
            const a = byName.get(String(x.api ?? "")), b = byName.get(String(x.other ?? ""));
            if (!a || !b)
                continue;
            const req = String(x.request ?? "").trim(), q = String(x.task ?? "").trim(), alt = String(x.alt ?? "").trim(), why = String(x.why ?? "").trim(), nb = String(x.notB ?? "").trim();
            const err = q.length < 20 || !nameFree(q) || !nameFree(alt) || why.length < 30 || nb.length < 20 || !nb.includes(b.name) || bad(req) ? "form" : checkRequest(a.name, req);
            if (err) {
                rj("p_pair");
                continue;
            }
            P.push({ id: `pair_${a.name}_${b.name}`, apis: [a.name, b.name], angle: "choice", q, alt, answer: `Use ${a.name}, not ${b.name}. ${why} ${nb}\n\n\`\`\`xml\n${req}\n\`\`\``, skill: "ascs_practical", writer: c.writer });
        }
    }
    let sq = 0;
    for (let i = 0; i < combos.length; i += QB) {
        const c = get(`pq_${i}`);
        if (!c)
            continue;
        c.res.forEach((x, gi) => {
            const group = c.groups[gi] ?? [];
            for (const t of Array.isArray(x.tasks) ? x.tasks : []) {
                const reqs = (Array.isArray(t.requests) ? t.requests : []).map(String), apis = (Array.isArray(t.apis) ? t.apis : []).map(String), q = String(t.task ?? "").trim(), alt = String(t.alt ?? "").trim(), why = String(t.why ?? "").trim();
                if (reqs.length < 2 || reqs.length > 5 || apis.length !== reqs.length || new Set(apis).size < 2 || q.length < 30 || !nameFree(q) || !nameFree(alt) || why.length < 40 || reqs.some(bad) || !apis.every((n) => group.includes(n))) {
                    rj("p_seq");
                    continue;
                }
                const err = reqs.map((r, k) => checkRequest(apis[k], r)).find(Boolean);
                if (err) {
                    rj("p_seq");
                    continue;
                }
                P.push({ id: `seq_${i}_${gi}_${sq++}`, apis, angle: "sequence", q, alt, answer: `${why}\n\nSend the requests in this order, in one message: ${apis.join(", then ")}.\n\n\`\`\`xml\n${envelope(reqs.map((r) => r.trim()).join("\n"))}\n\`\`\``, skill: "ascs_practical", writer: c.writer });
            }
        });
    }
    o.log(`${K.length} knowledge items and ${P.length} practical tasks pass the checks; rejected ${JSON.stringify(rej)}`);
    // ---- second agent checks the agent-written answers against the guide
    const VB = 5;
    const tV = [];
    const toCheck = [];
    K.forEach((it, idx) => { if (["explain", "goal", "usage"].includes(it.angle))
        toCheck.push({ kind: "k", idx }); });
    P.forEach((_, idx) => toCheck.push({ kind: "p", idx }));
    for (let i = 0; i < toCheck.length; i += VB) {
        const batch = toCheck.slice(i, i + VB), key = `v_${i}`;
        if (get(key))
            continue;
        const writers = new Set(batch.map((b) => (b.kind === "k" ? K[b.idx].alt : P[b.idx].writer)));
        tV.push({ key, kind: "verify", allowed: rot(i / VB, 4).filter((n) => !writers.has(n) || agents.length < 3), run: async (a) => {
                const system = `You check training items about the ASCS API against the API records. For each item decide whether the ANSWER is correct and complete given the records: the right API is named, every attribute, element and value in a request exists in the records and is used as the records describe, mandatory parameters are present, the order of several requests is sensible, and nothing is invented. Reply with ONLY JSON: {"results":[{"i":0,"ok":true}]}`;
                const user = batch.map((b, k) => { const it = b.kind === "k" ? K[b.idx] : P[b.idx]; const q = b.kind === "k" ? it.qs[0] : it.q; const apis = it.apis; return `#${k}\n${apis.map((n) => rec(byName.get(n), 600)).join("\n---\n")}\nQUESTION: ${q}\nANSWER: ${it.answer}`; }).join("\n\n=====\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", batch.length, key, (x) => x.ok !== true);
                put(key, res.map((x) => ({ i: Number(x.i), ok: x.ok === true })));
            } });
    }
    o.log(`${tV.length} verification batches`);
    if (tV.length)
        await runTasks(agents, tV, 2, o.log);
    const dropK = new Set(), dropP = new Set();
    let checked = 0;
    for (let i = 0; i < toCheck.length; i += VB) {
        const c = get(`v_${i}`);
        const batch = toCheck.slice(i, i + VB);
        if (!c) {
            batch.forEach((b) => (b.kind === "k" ? dropK : dropP).add(b.idx));
            continue;
        }
        checked += batch.length;
        const ok = new Set(c.filter((x) => x.ok).map((x) => x.i));
        batch.forEach((b, k) => { if (!ok.has(k))
            (b.kind === "k" ? dropK : dropP).add(b.idx); });
    }
    const Kf = K.filter((_, i) => !dropK.has(i)), Pf = P.filter((_, i) => !dropP.has(i));
    o.log(`verified ${checked}; kept ${Kf.length} knowledge items, ${Pf.length} practical tasks`);
    // ---- split and write
    const GUIDE = "Developers User Guide";
    const jl = (xs) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
    const cnt = (xs) => xs.reduce((m, x) => ((m[x.angle] = (m[x.angle] ?? 0) + 1), m), {});
    const row = (id, skill, type, topic, q, a) => ({ id, confirmed: true, skill, question_type: type, guide_name: GUIDE, page_ref: "ASCS APIs", source: "harness-ascs", topic, messages: [{ role: "user", content: q }, { role: "assistant", content: a }] });
    const out = {};
    // knowledge: one angle per API held out
    {
        const dir = join(o.outDir, "knowledge");
        mkdirSync(dir, { recursive: true });
        const byApi = new Map();
        for (const it of Kf)
            (byApi.get(it.apis[0]) ?? byApi.set(it.apis[0], []).get(it.apis[0])).push(it);
        const held = new Set(), tested = [];
        for (const [, xs] of byApi) {
            if (xs.length < 3)
                continue;
            const h = [...xs].sort((a, b) => hashN("h" + a.id) - hashN("h" + b.id))[0];
            held.add(h.id);
            tested.push(h);
        }
        const trainItems = Kf.filter((i) => !held.has(i.id));
        const train = trainItems.flatMap((it) => it.qs.map((q, k) => row(`${it.id}_q${k}`, it.skill, it.angle, it.apis[0], q, it.answer)));
        const valid = tested.map((it) => row(`${it.id}_t`, it.skill, it.angle, it.apis[0], it.qs[0], it.answer));
        const varied = tested.filter((it) => it.qs.length > 1).map((it) => ({ id: `${it.id}_v1`, base: `${it.id}_t`, kind: "valid", variant: 1, unit: it.apis[0], page: 0, topic: it.apis[0], question: it.qs[1], original: it.qs[0], reference: it.answer }));
        writeFileSync(join(dir, "sft_train.jsonl"), jl(train));
        writeFileSync(join(dir, "sft_valid.jsonl"), jl(valid));
        writeFileSync(join(dir, "varied_evalset.json"), JSON.stringify(varied, null, 1));
        out.knowledge = { apis: byApi.size, items: Kf.length, trainRows: train.length, testQuestions: valid.length, trainAngles: cnt(trainItems), testAngles: cnt(tested) };
        writeFileSync(join(dir, "report.md"), `# ASCS API knowledge dataset\n\nOne angle per API is held out; test questions are about trained APIs but never in training.\n\n\`\`\`json\n${JSON.stringify(out.knowledge, null, 1)}\n\`\`\`\n`);
    }
    // practical: per API one single task held out, 20% of choices and sequences held out
    {
        const dir = join(o.outDir, "practical");
        mkdirSync(dir, { recursive: true });
        const firstOf = new Map();
        const held = new Set();
        for (const p of Pf)
            if (p.angle === "single") {
                if (!firstOf.has(p.apis[0])) {
                    const sib = Pf.filter((x) => x.angle === "single" && x.apis[0] === p.apis[0]);
                    if (sib.length >= 2) {
                        const h = [...sib].sort((a, b) => hashN("h" + a.id) - hashN("h" + b.id))[0];
                        firstOf.set(p.apis[0], h.id);
                        held.add(h.id);
                    }
                }
            }
        for (const p of Pf)
            if (p.angle !== "single" && hashN("t" + p.id) < 0.2)
                held.add(p.id);
        const tr = Pf.filter((p) => !held.has(p.id)), te = Pf.filter((p) => held.has(p.id));
        const train = tr.flatMap((p) => [row(`${p.id}_a`, p.skill, p.angle, p.apis.join("+"), p.q, p.answer), row(`${p.id}_b`, p.skill, p.angle, p.apis.join("+"), p.alt, p.answer)]);
        const valid = te.map((p) => row(`${p.id}_t`, p.skill, p.angle, p.apis.join("+"), p.q, p.answer));
        const varied = te.map((p) => ({ id: `${p.id}_v1`, base: `${p.id}_t`, kind: "valid", variant: 1, unit: p.apis.join("+"), page: 0, topic: p.apis.join("+"), question: p.alt, original: p.q, reference: p.answer }));
        const checks = te.map((p) => ({ id: `${p.id}_t`, apis: p.apis, angle: p.angle }));
        writeFileSync(join(dir, "sft_train.jsonl"), jl(train));
        writeFileSync(join(dir, "sft_valid.jsonl"), jl(valid));
        writeFileSync(join(dir, "varied_evalset.json"), JSON.stringify(varied, null, 1));
        writeFileSync(join(dir, "valid_apis.json"), JSON.stringify(checks, null, 1));
        out.practical = { tasks: Pf.length, trainRows: train.length, testQuestions: valid.length, trainAngles: cnt(tr), testAngles: cnt(te), sequenceLengths: Pf.filter((p) => p.angle === "sequence").reduce((m, p) => ((m[p.apis.length] = (m[p.apis.length] ?? 0) + 1), m), {}) };
        writeFileSync(join(dir, "report.md"), `# ASCS API practical dataset\n\nTasks in plain words -> API choice and a complete, checked request; sequences send several requests in one SOAP message. Held-out: one single task per API and a fifth of the choices and sequences.\n\n\`\`\`json\n${JSON.stringify(out.practical, null, 1)}\n\`\`\`\n`);
    }
    return { ...out, rejected: rej };
}
