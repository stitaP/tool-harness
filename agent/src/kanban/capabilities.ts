/**
 * Capabilities: the ready tools a card should reuse before writing new code, and the memory that turns finished work into
 * new tools.
 *
 * Seen on the cookie board: 3,221 worker tool calls, 83% terminal, one tool_search, one use_tool, while the Tool Store had
 * maps.geofence, maps.route, ecom.create_order, payment.verify … for the very cards that rebuilt them from scratch. A small
 * model does not go looking for tools, so the harness finds them and puts them in front of it:
 *
 *  - sources: Tool Store tools, the project's service packs (harness/packs/<name>/README.md), modules already in the
 *    project, and the capability index (finished cards' modules and adopted packages, kept across cards and projects);
 *  - matcher: plain keyword scoring (no embedding model, so it runs the same on a phone, a laptop or a cloud runner);
 *  - index: a small JSON file per project (<project>/.stitap/capabilities.json) and one shared file (the profile's
 *    capabilities.json, or `capabilities.global_path`, which may live in a git repo that syncs between machines);
 *  - harvest: when a card is done, the code files it built are recorded with their exports, summary and check, so the
 *    next card finds them, and the `capability` tool can call their exported functions by name (a new tool, no codegen).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, relative, resolve } from "node:path";
import { exportsOf, keywords, tracked } from "./facts.js";

export type CapabilityKind = "store" | "pack" | "module" | "package";
export interface Capability {
  /** store:<id> · pack:<name> · module:<path> · package:<ecosystem>:<name> */
  id: string;
  kind: CapabilityKind;
  name: string;
  summary: string;
  keywords: string[];
  /** where it lives: a store id, a pack folder, a project path, a package name@version */
  source: string;
  exports?: string[];
  /** how to use it, as the worker should write it */
  how?: string;
  /** the check that proves it works (a finished card's test command) */
  test?: string;
  license?: string;
  /** the project folder a module capability belongs to (shared index entries from other projects) */
  project?: string;
  origin?: { card?: string; by?: string; at: string };
  uses?: number;
  last_used?: string;
}
export interface CapIndex { version: 1; caps: Capability[] }
export interface Match { cap: Capability; score: number; hits: string[]; /** a card word is in the capability's own name */ named?: boolean; /** the rarity of the card words in its name */ nameScore?: number }

const NOISE = new Set(["module", "modules", "function", "functions", "export", "exports", "import", "harness", "tool", "tools", "config",
  "configure", "setup", "support", "service", "services", "workflow", "flow", "flows", "basic", "simple", "the", "and", "for", "with",
  "from", "into", "this", "that", "code", "type", "types", "value", "list", "item", "items", "default", "true", "false", "null", "string",
  "number", "object", "array", "return", "returns", "const", "async", "await", "new", "file", "files", "path", "name", "names",
  "input", "exist", "requir", "configur", "count", "total", "detail", "option", "result", "status", "process", "manag", "handl", "chang"]);

/** Content words of a text: the board's keyword rules (stop words, plural/-ing/-ed folded) minus code noise. */
export function capWords(text: string, o: { short?: boolean } = {}): string[] {
  // the board's folding strips -s/-es but not a final -e ("geofences" → "geofenc", "geofence" stays): fold that too, so both meet
  // (the length rule is the board's, applied before the -e fold: "rule" → "rul" stays a word)
  const spaced = text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_./:-]+/g, " ");
  const words = keywords(spaced).filter((w) => !NOISE.has(w)).map((w) => w.replace(/e$/, ""));
  // short words the length rule drops but that name the thing exactly: acronyms in prose (UTR, OCR, UPI, QR, GST, EV), and
  // in identifiers (a path or a name: utr-ocr/ocr.py, upiDirect) every short word that is not code filler
  const short = (text.match(/\b[A-Z]{2,5}s?\b/g) ?? []).map((w) => w.replace(/s$/, "").toLowerCase());
  if (o.short) short.push(...(spaced.toLowerCase().match(/\b[a-z]{2,3}\b/g) ?? []));
  return [...new Set([...words.filter((w) => !NOISE.has(w)), ...short.filter((w) => !SHORT_NOISE.has(w))])];
}
const SHORT_NOISE = new Set(["src", "lib", "app", "api", "mjs", "cjs", "js", "ts", "tsx", "py", "sh", "md", "json", "yml", "the", "and",
  "for", "get", "set", "new", "old", "out", "run", "use", "add", "del", "put", "map", "key", "ids", "id", "at", "by", "to", "of", "in",
  "on", "is", "it", "as", "or", "do", "go", "up", "no", "io", "ui", "db", "fs", "os", "cli", "bin", "cmd", "tmp", "dir", "env", "var",
  "str", "num", "obj", "arr", "fn", "cb", "err", "msg", "res", "req", "ctx", "opt", "cfg", "dev", "mod", "pkg", "idx", "def", "val",
  "all", "any", "one", "two", "raw", "max", "min", "sum", "has", "not", "can", "may", "a", "an", "be", "if", "we", "us", "per", "via",
  "its", "but", "how", "why", "who", "our", "you", "are", "was", "own", "too", "see", "now", "off", "web", "dom", "css", "html", "url",
  "todo", "note", "pack", "harn", "ok", "pr", "nd", "st", "rd", "th", "etc", "ie", "eg", "vs", "x", "y", "z", "mod", "doc", "docs"]);

/** The words a capability is found by, by field (name 5, keywords 2, summary 1). */
function fields(cap: Capability): { name: Set<string>; key: Set<string>; sum: Set<string> } {
  return { name: new Set(capWords(`${cap.id} ${cap.name}`, { short: true })), key: new Set(cap.keywords), sum: new Set(capWords(cap.summary)) };
}

/**
 * How well a capability fits a card: each shared word counts by where it is (name 5, keywords 2, summary 1) times how rare
 * it is among all capabilities (`idf`; "geofence" in one tool says more than "alert" in twenty). A match needs a word in
 * the capability's name, or two different words (three for a Tool Store tool: their long descriptions overlap by chance).
 */
export function scoreCapability(cap: Capability, cardWords: string[], idf: (w: string) => number = () => 1, core: ReadonlySet<string> = new Set()): Match {
  const f = fields(cap);
  let score = 0, nameScore = 0;
  const hits: string[] = [];
  for (const w of new Set(cardWords)) {
    const k = core.has(w) ? 2 : 1;   // the card's title says what it is about: its words count double
    const s = f.name.has(w) ? 5 : f.key.has(w) ? 2 : f.sum.has(w) ? 1 : 0;
    if (s) { score += s * idf(w) * k; hits.push(w); }
    if (f.name.has(w)) nameScore += idf(w) * k;
  }
  const strong = hits.some((w) => f.name.has(w));
  // a Tool Store tool found by one word must be found by a title word ("geofences" in "Add Traccar geofences …"), not by
  // a passing word of the body ("operational", "dispatch")
  // … and a rare one: "daily" names a dozen tools, "geofence" one
  const enough = cap.kind === "store" ? (hits.length >= 3 || strong && (hits.length >= 2 || hits.some((w) => (core.size === 0 || core.has(w)) && f.name.has(w) && idf(w) >= 1.2))) : strong || hits.length >= 2;
  // a tool from an example project is a copy to adapt: the project's own tools and the Tool Store win at the same fit
  if (cap.id.startsWith("example")) score *= 0.8;
  return { cap, score: enough ? Math.round(score * 10) / 10 : 0, hits, named: strong, nameScore: Math.round(nameScore * 100) / 100 };
}

/** Rarity weights of words over a set of capabilities: ln(1 + N / (1 + df)), scaled so a typical word is about 1. */
export function rarity(caps: readonly Capability[]): (w: string) => number {
  const df = new Map<string, number>();
  for (const c of caps) { const f = fields(c); for (const w of new Set([...f.name, ...f.key, ...f.sum])) df.set(w, (df.get(w) ?? 0) + 1); }
  const n = Math.max(1, caps.length);
  const base = Math.log(1 + n / 11);   // a word found in about 10 capabilities weighs 1
  return (w) => Math.log(1 + n / (1 + (df.get(w) ?? 0))) / base;
}

/**
 * The best capabilities for a card's text, at most `max`, at most `perKind` of each kind, above `min` points, best score
 * first. The card's title (`title`) counts double and decides one-word Tool Store matches, so the one tool the card is
 * about (maps.geofence for "Add Traccar geofences …") is not pushed out by tools that share passing words.
 */
export function matchCapabilities(text: string, caps: readonly Capability[], o: { max?: number; perKind?: number; min?: number; exclude?: (c: Capability) => boolean; title?: string } = {}): Match[] {
  const words = capWords(`${text}\n${o.title ?? ""}`);
  if (!words.length) return [];
  const idf = rarity(caps);
  const core = new Set(o.title ? capWords(o.title) : []);
  const seen = new Map<CapabilityKind, number>();
  return caps.filter((c) => !o.exclude?.(c)).map((c) => scoreCapability(c, words, idf, core)).filter((m) => m.score >= (o.min ?? 4))
    .sort((a, b) => b.score - a.score || (b.nameScore ?? 0) - (a.nameScore ?? 0) || (b.cap.uses ?? 0) - (a.cap.uses ?? 0))
    .filter((m) => { const n = seen.get(m.cap.kind) ?? 0; if (n >= (o.perKind ?? 3)) return false; seen.set(m.cap.kind, n + 1); return true; })
    .slice(0, o.max ?? 6);
}

// ── sources ─────────────────────────────────────────────────────

interface StoreToolLike { id: string; name: string; category: string; description: string; tags?: string[]; executable?: boolean; parameters?: { name: string; type: string; required?: boolean }[] }

/** Tool Store tools as capabilities, with the use_tool call the worker should write. */
export function storeCaps(tools: readonly StoreToolLike[]): Capability[] {
  return tools.filter((t) => t.executable !== false).map((t) => {
    const params = (t.parameters ?? []).slice(0, 5).map((p) => `"${p.name}": <${p.type}${p.required ? "" : ", optional"}>`).join(", ");
    return {
      id: `store:${t.id}`, kind: "store" as const, name: t.name || t.id, summary: t.description.slice(0, 300),
      keywords: capWords(`${t.category} ${(t.tags ?? []).join(" ")}`), source: t.id,
      how: `use_tool({"name": "store:${t.id}", "arguments": {${params}}})`,
    };
  });
}

/** The project's service packs: harness/packs/<name>/README.md (or packs/<name>/README.md). */
export function packCaps(cwd: string): Capability[] {
  const out: Capability[] = [];
  for (const base of ["harness/packs", "packs"]) {
    const dir = join(cwd, base);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const readme = join(dir, name, "README.md");
      if (!existsSync(readme)) continue;
      const src = readFileSync(readme, "utf8");
      const title = (src.match(/^#\s+(.+)$/m)?.[1] ?? name).replace(/\s*\(US\d+\)\s*$/, "").trim();
      const what = (src.match(/##\s*What this pack is for\s*\n+([^\n#][\s\S]*?)(?:\n#|\n\n##|$)/i)?.[1] ?? src.split("\n").filter((l) => l.trim() && !l.startsWith("#"))[0] ?? "").trim();
      out.push({ id: `pack:${name}`, kind: "pack", name: title, summary: what.slice(0, 300), keywords: capWords(`${name} ${title}`), source: `${base}/${name}`,
        how: `configure the pack in ${base}/${name} (read its README: versions, settings, the check it ships); do not write a replacement` });
    }
  }
  return out;
}

const CODE = /\.(ts|mts|js|mjs|py)$/;
const SKIP = /(^|\/)(tests?|__tests__|node_modules|\.stitap|design|dist|build|e2e)\/|(^|\/)(test_[^/]+|[^/]+\.(test|spec)\.\w+|conftest\.py)$|\.d\.ts$/;

/** The first sentence of a file's top comment (/** … *\/, //, # or a Python docstring). */
export function summaryOf(src: string): string {
  const text = topComment(src);
  return (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).slice(0, 240).trim();
}

/** A file's whole top comment as one line (what its author says it does). */
export function topComment(src: string): string {
  const m = src.match(/^\s*\/\*\*?([\s\S]*?)\*\//) ?? src.match(/^\s*((?:\/\/[^\n]*\n)+)/) ?? src.match(/^\s*(?:#![^\n]*\n)?\s*(?:"""|''')([\s\S]*?)(?:"""|''')/) ?? src.match(/^\s*((?:#[^\n]*\n)+)/);
  return (m?.[1] ?? "").replace(/^\s*(\*|\/\/|#)\s?/gm, " ").replace(/\s+/g, " ").trim();
}

/** One code file as a module capability (undefined for a file with nothing exported). */
export function moduleCap(cwd: string, rel: string, extra: Partial<Capability> = {}): Capability | undefined {
  let src = "";
  try { src = readFileSync(join(cwd, rel), "utf8"); } catch { return undefined; }
  const ext = extname(rel);
  const exports = exportsOf(src, ext).filter((e) => !/^[A-Z][A-Za-z]*(Props|Options|Input|Result)?$/.test(e) || /[a-z]/.test(e));
  if (!exports.length) return undefined;
  const summary = summaryOf(src);
  const fn = exports.find((e) => /^[a-z]/.test(e)) ?? exports[0];
  const how = ext === ".py"
    ? `from ${rel.replace(/\.py$/, "").replace(/\//g, ".")} import ${exports.slice(0, 3).join(", ")}`
    : `import { ${exports.slice(0, 3).join(", ")} } from "<relative path to ${rel}>"  (or run it: use_tool({"name": "capability", "arguments": {"action": "call", "target": "${rel}", "fn": "${fn}", "args": [ … ]}}))`;
  return { id: `module:${rel}`, kind: "module", name: rel.replace(/.*\//, "").replace(/\.\w+$/, ""), summary, keywords: [...new Set([...capWords(`${rel} ${exports.join(" ")}`, { short: true }), ...capWords(topComment(src).slice(0, 800))])].slice(0, 40),
    source: rel, exports, how, project: resolve(cwd), ...extra };
}

/** Code modules the project already has (git-tracked, not tests): reuse candidates for every card. */
export function projectModuleCaps(cwd: string, limit = 400): Capability[] {
  const out: Capability[] = [];
  for (const rel of tracked(cwd)) {
    if (!CODE.test(rel) || SKIP.test(rel)) continue;
    const c = moduleCap(cwd, rel);
    if (c) out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

// ── example projects (finished projects the harness built, shipped as worked examples) ──

/** The harness's own examples folder (<repo>/examples, next to agent/), plus any configured extra folders. */
export function exampleRoots(extra: readonly string[] = []): string[] {
  const own = fileURLToPath(new URL("../../../examples/", import.meta.url));
  return [own, ...extra.map((p) => resolve(p.replace(/^~(?=\/)/, process.env.HOME ?? "~")))].filter((p, i, a) => existsSync(p) && a.indexOf(p) === i);
}

function walkCode(dir: string, base = dir, out: string[] = [], limit = 600): string[] {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names.sort()) {
    if (out.length >= limit) break;
    if (n.startsWith(".") || n === "node_modules" || n === "out" || n === "dist") continue;
    const p = join(dir, n); const rel = relative(base, p);
    let isDir = false;
    try { isDir = statSync(p).isDirectory(); } catch { continue; }
    if (isDir) walkCode(p, base, out, limit);
    else if (CODE.test(rel) && !SKIP.test(rel)) out.push(rel);
  }
  return out;
}

const EXAMPLE_CACHE = new Map<string, Capability[]>();
/**
 * Every example project's modules and service packs as copy-from capabilities: a new project finds the tool a finished
 * project already built and tested (Traccar positions, UPI QR, route plans, OCR …) and copies it instead of rebuilding.
 * The example's own index adds what only it knows: the card that built a module and that card's check.
 */
export function exampleCaps(roots: readonly string[], here = ""): Capability[] {
  const out: Capability[] = [];
  for (const root of roots) {
    let names: string[] = [];
    try { names = readdirSync(root).filter((n) => !n.startsWith(".") && statSync(join(root, n)).isDirectory()); } catch { continue; }
    for (const name of names) {
      const dir = join(root, name);
      if (here && resolve(here) === resolve(dir)) continue;
      if (!EXAMPLE_CACHE.has(dir)) {
        const known = new Map(loadIndex(projectIndexPath(dir)).caps.map((c) => [c.source, c]));
        const list: Capability[] = [];
        for (const rel of walkCode(dir)) {
          const c = moduleCap(dir, rel);
          if (!c) continue;
          const k = known.get(rel);
          list.push({ ...c, id: `example:${name}/${rel}`, project: dir, ...(k?.origin ? { origin: k.origin } : {}), ...(k?.test ? { test: k.test } : {}),
            keywords: [...new Set([...c.keywords, ...(k?.keywords ?? [])])],
            how: `copy ${join(dir, rel)} into this project (built and tested in example project ${name}${k?.origin?.card ? ` by ${k.origin.card}` : ""}; its check: ${k?.test ?? "see its tests/"}), then adapt names and settings` });
        }
        for (const p of packCaps(dir)) list.push({ ...p, id: `example-pack:${name}/${p.source.replace(/.*\//, "")}`, project: dir,
          how: `copy the folder ${join(dir, p.source)} into ${p.source} of this project, then configure it (its README has versions, settings and the check); do not write a replacement` });
        EXAMPLE_CACHE.set(dir, list);
      }
      out.push(...EXAMPLE_CACHE.get(dir)!);
    }
  }
  return out;
}

// ── the index (memory of finished work) ─────────────────────────

export function loadIndex(path: string): CapIndex {
  try { const j = JSON.parse(readFileSync(path, "utf8")); if (Array.isArray(j?.caps)) return { version: 1, caps: j.caps }; } catch { /* none yet */ }
  return { version: 1, caps: [] };
}

/** Add or update capabilities (same id: newer facts win, use counts add up), written atomically and sorted. */
export function saveIndex(path: string, add: readonly Capability[], o: { touch?: string[] } = {}): CapIndex {
  const idx = loadIndex(path);
  const byId = new Map(idx.caps.map((c) => [c.id, c]));
  for (const c of add) {
    const old = byId.get(c.id);
    byId.set(c.id, { ...old, ...c, uses: (old?.uses ?? 0) + (c.uses ?? 0), origin: c.origin ?? old?.origin });
  }
  for (const id of o.touch ?? []) {
    const c = byId.get(id);
    if (c) byId.set(id, { ...c, uses: (c.uses ?? 0) + 1, last_used: new Date().toISOString() });
  }
  const out: CapIndex = { version: 1, caps: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)) };
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  renameSync(tmp, path);
  return out;
}

/**
 * What a finished card leaves behind as reusable capabilities: each code file it built that exports something, with the
 * card's check as its proof. Tests, configs and data files are not capabilities.
 */
export function harvestCard(cwd: string, card: { key?: string; files?: string[]; test_cmd?: string }, by = "worker"): Capability[] {
  const at = new Date().toISOString();
  return (card.files ?? []).filter((f) => CODE.test(f) && !SKIP.test(f) && existsSync(join(cwd, f)))
    .map((f) => moduleCap(cwd, relative(cwd, resolve(cwd, f)), { test: card.test_cmd, origin: { card: card.key, by, at } }))
    .filter((c): c is Capability => !!c);
}

/**
 * Names a new file exports that an existing module (not one of the card's own files) already exports: the card is
 * rewriting something the project has. Generic names (run, main, config …) do not count.
 */
export function duplicateExports(newCap: Capability, existing: readonly Capability[]): { cap: Capability; names: string[] }[] {
  const GENERIC = new Set(["run", "main", "init", "config", "default", "handler", "create", "update", "get", "set", "list", "validate", "parse", "format", "load", "save"]);
  const mine = new Set((newCap.exports ?? []).filter((n) => !GENERIC.has(n.toLowerCase())));
  return existing.filter((c) => c.kind === "module" && c.id !== newCap.id)
    .map((c) => ({ cap: c, names: (c.exports ?? []).filter((n) => mine.has(n)) }))
    .filter((d) => d.names.length >= 2);
}

/** The prompt section: ready tools first, with exactly how to use each. Empty when nothing matched. */
export function readyToolsBlock(matches: readonly Pick<Match, "cap" | "hits">[]): string {
  if (!matches.length) return "";
  const lines = matches.map(({ cap, hits }) => {
    const what = cap.id.startsWith("example") ? `from example project ${cap.id.replace(/^example(-pack)?:/, "").split("/")[0]}${cap.kind === "pack" ? " (service pack)" : ""}` : cap.kind === "store" ? "Tool Store tool" : cap.kind === "pack" ? "service pack" : cap.kind === "package" ? `adopted package${cap.license ? ` (${cap.license})` : ""}` : `module${cap.origin?.card ? ` built by ${cap.origin.card}` : ""}`;
    return `- ${cap.id} — ${what}: ${cap.summary || cap.name}${hits.length ? ` [matches: ${hits.slice(0, 4).join(", ")}]` : ""}\n  use: ${cap.how ?? cap.source}`;
  });
  return `READY TOOLS (found for this card — reuse them before writing new code):\n${lines.join("\n")}\n` +
    "Configure or call these, or import the module, instead of writing a new version. Write new code only for what none of them does, " +
    "and say in your report which ready tool you used (or why none fit). use_tool(\"capability\", {action: \"search\", query: …}) finds more; use_tool(\"adopt\", {action: \"search\", query: …}) finds an open-source package.";
}

/** The shared index path: `capabilities.global_path` (a git-synced folder works), else the profile's capabilities.json. */
export function globalIndexPath(home: string, configured?: string): string {
  return configured ? resolve(configured.replace(/^~(?=\/)/, process.env.HOME ?? "~")) : join(home, "capabilities.json");
}
export function projectIndexPath(cwd: string): string { return join(cwd, ".stitap", "capabilities.json"); }
