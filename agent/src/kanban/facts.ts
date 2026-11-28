/**
 * Card facts: the few spec lines a card needs, the project files it should reuse, and what the project is made of.
 *
 * A slow local model spends much of a ticket hunting the spec for facts (grep, read a page, grep again — each step
 * minutes on a CPU) and rebuilding code earlier cards already wrote. Putting the matching lines and the reusable files
 * straight into the card's prompt means it reads them once, in the first prompt (which the server keeps cached).
 */
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { spawnSync } from "node:child_process";

const STOP = new Set(("about above after again against also always among another before being below between both cannot could " +
  "does doing down during each every from have having into itself just like more most must never only other over same should " +
  "some such than that their them then there these they this those through under until upon very want what when where which " +
  "while will with within without would your yours make made uses using used user users story card cards file files spec check " +
  "checks test tests page pages owner owners add adds added create creates build builds keep kept work works need needs needed " +
  "show shows step steps field fields value values clearly beyond covered story's harness system systems section ticket tickets " +
  "verify verified handling logic content data note notes based first second part parts item items thing things").split(" "));

export function keywords(text: string): string[] {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z][a-z0-9_-]{3,}/g) ?? []) {
    const k = w.replace(/(ing|ed|es|s)$/, "");
    if (!STOP.has(w) && !STOP.has(k) && k.length >= 4) out.add(k);
  }
  return [...out];
}

const hasWord = (line: string, k: string) => line.toLowerCase().includes(k);

/**
 * The spec lines that best match a card's own words, in spec order (at most `max`). Rarer words count more, so
 * "fssai" or "jaggery" pick their lines while words used everywhere do not. Link lists and headings are skipped.
 */
export function specFacts(spec: string, cardText: string, max = 4): { line: number; text: string }[] {
  const keys = keywords(cardText);
  if (!keys.length) return [];
  // a bullet wrapped over several lines is one fact: join indented continuation lines onto the line they continue
  const units: { i: number; t: string }[] = [];
  spec.split("\n").forEach((raw, i) => {
    const prev = units[units.length - 1];
    if (prev && /^\s{2,}\S/.test(raw) && !/^\s*([-*]|\d+\.)\s/.test(raw) && prev.t) prev.t += ` ${raw.trim()}`;
    else units.push({ i, t: raw.trim() });
  });
  const cand = units.filter(({ t }) =>
    t.length >= 25 && !/^#{1,6}\s/.test(t) && !/^\|?\s*-{3,}/.test(t) && !/https?:\/\//.test(t));
  const df = new Map<string, number>();
  for (const k of keys) df.set(k, cand.filter(({ t }) => hasWord(t, k)).length);
  // only words that pick out a few lines carry weight; a word in a fifth of the spec says little about this card
  const idf = (k: string) => { const d = df.get(k) ?? 0; return d && d <= Math.max(3, cand.length / 5) ? Math.log(1 + cand.length / d) : 0; };
  const scored = cand.map(({ i, t }) => {
    const hit = keys.filter((k) => hasWord(t, k) && idf(k) > 0);
    return { i, t, n: hit.length, s: hit.reduce((a, k) => a + idf(k), 0) };
  }).filter((x) => x.s > 0);
  if (!scored.length) return [];
  const top = Math.max(...scored.map((x) => x.s));
  return scored.filter((x) => x.s >= top * 0.4 && (x.n >= 2 || x.s >= top * 0.8)).sort((a, b) => b.s - a.s).slice(0, max)
    .sort((a, b) => a.i - b.i).map(({ i, t }) => ({ line: i + 1, text: t.length > 420 ? `${t.slice(0, 420)}…` : t }));
}

/** The card's own words: title, user story, what, owner inputs, test cases, acceptance and file names (not the epic, rules or spec path). */
export function cardWords(c: { title: string; body?: string; acceptance?: string[]; files?: string[] }): string {
  const body = c.body ?? "";
  const pick = (label: string) => { const m = new RegExp(`${label}\\n([\\s\\S]*?)(\\n\\n|$)`).exec(body); return m ? m[1] : ""; };
  const what = /^- What: (.*)$/m.exec(body)?.[1] ?? "";
  const files = (c.files ?? []).map((f) => f.replace(/.*\//, "").replace(/\.[a-z]+$/, "").replace(/[-_]/g, " ")).join(" ");
  return [c.title, pick("USER STORY"), what, pick("INPUTS NEEDED FROM THE OWNER[^\\n]*"), pick("TEST CASES"), ...(c.acceptance ?? []), files].join("\n");
}

/** Files git tracks in the project (falls back to nothing outside a repo). */
export function tracked(cwd: string): string[] {
  const r = spawnSync("git", ["ls-files"], { cwd, encoding: "utf8", timeout: 5000 });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

const CODE = /\.(ts|tsx|js|mjs|py|json)$/;
/** Names a code file exports (TS/JS exports, Python top-level defs and constants). */
export function exportsOf(src: string, ext: string): string[] {
  const names = new Set<string>();
  if (ext === ".py") for (const m of src.matchAll(/^(?:def|class)\s+([A-Za-z]\w*)|^([A-Z][A-Z0-9_]{2,})\s*=/gm)) names.add(m[1] ?? m[2]);
  else if (ext !== ".json") for (const m of src.matchAll(/export\s+(?:async\s+)?(?:const|let|function|class|type|interface|enum)\s+(\w+)/g)) names.add(m[1]);
  return [...names].slice(0, 12);
}

/** Already-built project files (not tests) that match the card's words: reuse them instead of writing new copies. */
export function reuseFiles(cwd: string, cardText: string, max = 3): { path: string; exports: string[] }[] {
  const keys = keywords(cardText);
  const files: { path: string; low: string; src: string }[] = [];
  for (const p of tracked(cwd)) {
    if (!CODE.test(p) || /(^|\/)(tests?|node_modules|\.stitap|design)\//.test(p) || /(^|\/)(test_|.*\.test\.)/.test(p) || /package(-lock)?\.json$|tsconfig|eslint/.test(p)) continue;
    let src = ""; try { src = readFileSync(join(cwd, p), "utf8"); } catch { continue; }
    if (src.length <= 200_000) files.push({ path: p, low: `${p}\n${src}`.toLowerCase(), src });
  }
  if (!files.length) return [];
  // a word found in most files (e.g. "erpnext" in an ERPNext project) does not point at any one of them
  const df = new Map(keys.map((k) => [k, files.filter((f) => f.low.includes(k)).length]));
  const w = (k: string) => { const d = df.get(k) ?? 0; return d && d <= Math.max(1, files.length / 3) ? Math.log(1 + files.length / d) : 0; };
  const scored = files.map((f) => ({ ...f, s: keys.reduce((a, k) => a + (f.path.toLowerCase().includes(k) ? 3 * w(k) : f.low.includes(k) ? w(k) : 0), 0) })).filter((f) => f.s > 0);
  if (!scored.length) return [];
  const top = Math.max(...scored.map((f) => f.s));
  return scored.filter((f) => f.s >= top * 0.5).sort((a, b) => b.s - a.s).slice(0, max).map((f) => ({ path: f.path, exports: exportsOf(f.src, extname(f.path)) }));
}

/** One line on what the project is made of, so a card naming another stack does not silently add one. */
export function projectShape(cwd: string): string {
  const files = tracked(cwd);
  if (!files.length) return "";
  const count = (re: RegExp) => files.filter((f) => re.test(f)).length;
  const parts: string[] = [];
  const ts = count(/\.tsx?$/), py = count(/\.py$/), tsx = count(/\.tsx$/), html = count(/\.html?$/);
  if (ts) parts.push(`${ts} TypeScript file(s)${tsx ? ` (${tsx} .tsx)` : ""}`);
  if (py) parts.push(`${py} Python file(s)`);
  if (html) parts.push(`${html} HTML file(s)`);
  let pkg: any = {};
  try { pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")); } catch { /* none */ }
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const ui = ["react", "next", "vue", "svelte", "@angular/core"].filter((d) => d in deps);
  const dirs = ["src", "tests", "templates", "erpnext", "scripts", "docs"].filter((d) => existsSync(join(cwd, d)));
  return `So far the project has ${parts.join(", ") || "no code yet"}; folders: ${dirs.join(", ") || "none"}; ` +
    `UI framework in package.json: ${ui.join(", ") || "none"}. Earlier cards' checks must keep passing after this card ` +
    `(for example \`npx tsc --noEmit\` covers every .ts/.tsx file under src/).`;
}

/** The prompt block, or "" when there is nothing useful to add. */
export function factsBlock(cwd: string, specRel: string | undefined, cardText: string, o: { shape?: boolean } = {}): string {
  const parts: string[] = [];
  if (specRel) {
    let spec = ""; try { spec = readFileSync(join(cwd, specRel), "utf8"); } catch { /* no spec */ }
    const f = spec ? specFacts(spec, cardText) : [];
    if (f.length) parts.push(`FACTS FROM THE SPEC FOR THIS CARD (copied from ${specRel}; use them exactly as written; you do not need to search the spec for these. Where a line here disagrees with the owner's data or owner requirements, the owner's words win; read the spec only for something this card needs that is not here):\n${f.map((x) => `- [line ${x.line}] ${x.text}`).join("\n")}`);
  }
  const r = reuseFiles(cwd, cardText);
  if (r.length) parts.push(`ALREADY BUILT — REUSE, DO NOT REWRITE (earlier cards wrote and tested these; import from them instead of copying their values):\n${r.map((x) => `- ${x.path}${x.exports.length ? `: ${x.exports.join(", ")}` : ""}`).join("\n")}`);
  const shape = o.shape === false ? "" : projectShape(cwd);
  if (shape) parts.push(`PROJECT SHAPE: ${shape}`);
  return parts.join("\n\n");
}
