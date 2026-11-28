/**
 * Stack choice for a site: which front-end framework and which headless CMS from the template catalog.
 *
 * The harness narrows the catalog to packs that can take pushed content (each has a content adapter: a front-end
 * renders the harness's page blocks from the CMS API, a CMS has the matching content model), that fit the site
 * kind and the memory budget. The model then picks from that shortlist only (schema enum) and says why; the harness
 * checks that the front-end can read the chosen CMS. A reply that is not usable falls back to the best-scored pair,
 * so the step always ends with a working choice (recorded in content/stack.json with who made it).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalog, TEMPLATES_DIR } from "../tools/sitetemplate.js";
import { extractJson, forServer } from "./pipeline.js";
import { siteFromSpec } from "./static-site.js";
export const SITE_KINDS = ["content", "blog", "docs", "store", "portal"];
/** Catalog entries that can take pushed content: they declare "content" and their adapter folder exists. */
export function contentPacks(catalog = loadCatalog(), packsDir = join(TEMPLATES_DIR, "packs")) {
    const out = [];
    for (const t of catalog) {
        if (!t.content?.adapter || !existsSync(join(packsDir, t.content.adapter)))
            continue;
        out.push({ ...t.content, id: t.id, title: t.title, license: t.license, framework: t.framework });
    }
    return out;
}
/** What kind of site the spec describes (word evidence; "content" when nothing else stands out). */
export function siteKind(spec) {
    const s = spec.toLowerCase();
    const score = { content: 1, blog: 0, docs: 0, store: 0, portal: 0 };
    const count = (re) => (s.match(re) ?? []).length;
    score.store += 2 * count(/\b(cart|checkout|buy|price|product|order|shop|store|payment)s?\b/g);
    score.blog += 2 * count(/\b(blog|post|article|author|rss|newsletter)s?\b/g);
    score.docs += 2 * count(/\b(documentation|docs|api reference|guide|tutorial|changelog)\b/g);
    score.portal += 2 * count(/\b(login|sign in|account|dashboard|member|portal|loan|apply)s?\b/g);
    score.content += count(/\b(facts?|sources?|history|timeline|gallery|about|craft|figures?)\b/g);
    return SITE_KINDS.reduce((a, b) => (score[b] > score[a] ? b : a), "content");
}
/** Front-ends and CMSs that suit the kind and fit the memory budget (front-end build + CMS run together). */
export function shortlist(packs, kind, budgetMb) {
    const fe = packs.filter((p) => p.role === "frontend" && p.fits.includes(kind));
    const cms = packs.filter((p) => p.role === "cms" && p.fits.includes(kind));
    const pairs = [];
    for (const f of fe)
        for (const c of cms)
            if (f.reads?.includes(c.id) && f.memory_mb + c.memory_mb <= budgetMb)
                pairs.push([f, c]);
    const used = (role) => new Set(pairs.map((p) => (role === "f" ? p[0] : p[1]).id));
    return { frontends: fe.filter((p) => used("f").has(p.id)), cms: cms.filter((p) => used("c").has(p.id)), pairs };
}
/** The harness's own pick: the lightest pair that suits the kind (fewest MB, then catalog order). */
function fallbackPair(pairs) {
    return [...pairs].sort((a, b) => (a[0].memory_mb + a[1].memory_mb) - (b[0].memory_mb + b[1].memory_mb))[0];
}
const SYSTEM = `You choose the technology for a website. Reply with ONE JSON object and nothing else, matching the schema.
Pick the front-end framework and the headless CMS from the lists you are given, the pair that best fits the SPEC: how the site should look and what its pages need. Only pairs where the front-end reads that CMS work. Say why in one or two sentences.`;
export async function chooseStack(o, deps) {
    const site = siteFromSpec(o.spec);
    const kind = siteKind(o.spec);
    const budget = o.budgetMb ?? 4096;
    const sl = shortlist(contentPacks(o.catalog, o.packsDir), kind, budget);
    if (!sl.pairs.length)
        throw new Error(`no front-end and CMS pair in the catalog suits a ${kind} site within ${budget} MB (packs need a content adapter under templates/packs/)`);
    const candidates = { frontends: sl.frontends.map((p) => p.id), cms: sl.cms.map((p) => p.id) };
    const line = (p) => `- ${p.id}: ${p.title}. ${p.looks}. Needs about ${p.memory_mb} MB.${p.reads ? ` Reads: ${p.reads.filter((r) => candidates.cms.includes(r)).join(", ")}.` : ""}`;
    const user = `SITE: ${site.name} (a ${kind} site, pages: ${site.pages.map((p) => p.file).join(", ")})\n\nSPEC:\n${o.spec}\n\nFRONT-END FRAMEWORKS:\n${sl.frontends.map(line).join("\n")}\n\nHEADLESS CMS:\n${sl.cms.map(line).join("\n")}${o.look ? `\n\nTHE LOOK THE OWNER WANTS (pick the front-end that can carry it best):\n${o.look}` : ""}`;
    const schema = {
        type: "object", additionalProperties: false, required: ["frontend", "cms", "reason"],
        properties: { frontend: { type: "string", enum: candidates.frontends }, cms: { type: "string", enum: candidates.cms }, reason: { type: "string", minLength: 20, maxLength: 300 } },
    };
    let note = "";
    for (let i = 0; i < 2; i++) {
        try {
            const reply = await deps.chat({
                messages: [{ role: "system", content: SYSTEM }, { role: "user", content: note ? `${user}\n\nYour previous choice was not usable: ${note}. Choose again.` : user }],
                json: true, stream: false, temperature: 0.2, maxTokens: 400, thinkingBudget: 256, schema: { name: "stack_choice", schema: forServer(schema) }, signal: o.signal,
            });
            const c = extractJson(reply.content);
            const pair = sl.pairs.find(([f, m]) => f.id === c.frontend && m.id === c.cms);
            if (pair && typeof c.reason === "string" && c.reason.trim().length >= 20) {
                deps.progress?.("stack", `model chose ${c.frontend} + ${c.cms}: ${c.reason}`);
                return { kind, frontend: c.frontend, cms: c.cms, reason: c.reason.trim(), by: "model", candidates };
            }
            note = !candidates.frontends.includes(c.frontend) || !candidates.cms.includes(c.cms) ? `"${c.frontend}" + "${c.cms}" is not on the lists` : pair ? "the reason is missing" : `${c.frontend} cannot read ${c.cms}`;
        }
        catch (e) {
            if (o.signal?.aborted)
                throw e;
            note = `no usable reply (${e?.message ?? e})`;
        }
        deps.progress?.("stack", `choice ${i + 1} not usable: ${note}`);
    }
    const [f, c] = fallbackPair(sl.pairs);
    return { kind, frontend: f.id, cms: c.id, reason: `the lightest pair that suits a ${kind} site (${f.memory_mb + c.memory_mb} MB)`, by: "fallback", note, candidates };
}
export function saveStack(contentDir, s) {
    writeFileSync(join(contentDir, "stack.json"), JSON.stringify(s, null, 2) + "\n");
}
export function loadStack(contentDir) {
    const p = join(contentDir, "stack.json");
    try {
        return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined;
    }
    catch {
        return undefined;
    }
}
