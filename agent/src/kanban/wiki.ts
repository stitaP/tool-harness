/**
 * The capability wiki: one short page per reusable module, written by the model from the module's code, its test and the
 * card that built it, so a later card reuses it from ~300 tokens instead of reading the whole file (DineFlow, 2026-11-27:
 * 2,020 tool calls, 9 of them ready tools; the average model call carried 27k prompt tokens, mostly files being read).
 *
 * A page lives next to the shared capability index (<index dir>/wiki/<slug>.md) and starts with a header naming its source
 * file and the source's hash. A page whose source changed is stale and is not shown (rewrite it with `kanban wiki build`).
 * Every function a page names must exist in the source, or the page is written again (then dropped): a wrong page is worse
 * than no page.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Capability } from "./capabilities.js";

export type WikiChat = (system: string, user: string, maxTokens: number) => Promise<string>;

/** The file a module capability stands for (shared-index entries carry their project; examples carry the path in `how`). */
export function capFile(cap: Capability, cwd = process.cwd()): string | null {
  if (cap.kind !== "module") return null;
  if (cap.project) return join(cap.project, cap.source);
  const m = (cap.how ?? "").match(/^copy (?:or vendor )?(\/\S+)/);
  if (m) return m[1];
  return join(cwd, cap.source);
}

export const wikiDir = (indexPath: string) => join(dirname(indexPath), "wiki");
const slug = (id: string) => id.replace(/^(module|example):/, "").replace(/[^\w.-]+/g, "_").slice(0, 160);
export const pagePath = (indexPath: string, cap: Capability) => join(wikiDir(indexPath), `${slug(cap.id)}.md`);
const hash = (t: string) => createHash("sha1").update(t).digest("hex").slice(0, 12);

/** Names a module really exports (functions, consts, classes, types, `export { … }`). */
export function exportedNames(src: string): Set<string> {
  const have = new Set<string>();
  for (const x of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|interface|type|enum)\s+(\w+)/g)) have.add(x[1]);
  for (const x of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const n of x[1].split(",")) { const name = n.trim().split(/\s+as\s+/).pop(); if (name) have.add(name); }
  for (const x of src.matchAll(/^def\s+(\w+)|^class\s+(\w+)/gm)) have.add(x[1] ?? x[2]);   // python modules
  return have;
}

/** Function-like names a page claims, from its USE section's code (`name(`). */
export function claimedNames(page: string): string[] {
  const use = page.split(/\n## /).find((s) => /^USE\b/i.test(s)) ?? "";
  const names = new Set<string>();
  for (const x of use.matchAll(/\b([A-Za-z_]\w{2,})\s*\(/g)) if (!/^(new|if|for|while|switch|return|function|await|async|catch|import|require|console|assert|test|describe|it|fetch|JSON|Object|Array|Math|Number|String|Date|Promise|setTimeout)$/.test(x[1])) names.add(x[1]);
  return [...names];
}

const SYS = `You write one capability wiki page for a reusable code module, so another coding agent can reuse the module from this page alone, without reading the file. Use only what the source shows; never invent a function, parameter, file or setting. Plain text and code, no praise. Keep it under 350 words. Exactly these sections:

## WHAT
Two lines: what it does and for which business task.

## USE
The exported functions/classes another project calls, each with its exact signature from the source, then ONE short working example call in a code block (the import path as a placeholder <path>/module).

## ADAPT
What to change when copying it into another project: names, settings, data paths, constants, env variables, and what to keep.

## CHECK
The test command that proves it works and what the tests cover.

## GOTCHAS
Mistakes to avoid when reusing it (from the code and the build history given), one line each. "None known" if none.`;

/** Write (or rewrite) the page for one module. Returns the page path, or null when the model could not write a correct page. */
export async function buildPage(chat: WikiChat, indexPath: string, cap: Capability, o: { cwd?: string; card?: string; test?: string } = {}): Promise<string | null> {
  const file = capFile(cap, o.cwd); if (!file || !existsSync(file)) return null;
  const src = readFileSync(file, "utf8");
  const have = exportedNames(src);
  const user = `MODULE: ${cap.id}\nFILE: ${file}\nSUMMARY: ${cap.summary}\nEXPORTS (from the source): ${[...have].join(", ") || "(none found)"}\nCHECK: ${cap.test ?? o.test ?? "(unknown)"}${o.card ? `\nBUILT BY CARD:\n${o.card.slice(0, 2500)}` : ""}\n\nSOURCE:\n\`\`\`\n${src.slice(0, 14000)}${src.length > 14000 ? "\n…(cut)" : ""}\n\`\`\``;
  let page = "", missing: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    page = (await chat(SYS, attempt ? `${user}\n\nYour previous page named functions the source does not export: ${missing.join(", ")}. Use only these exports: ${[...have].join(", ")}.` : user, 1400)).trim();
    page = page.replace(/^```(?:markdown|md)?\n|\n```$/g, "").trim();
    if (!/## USE/i.test(page)) { missing = ["(no USE section)"]; continue; }
    missing = claimedNames(page).filter((n) => !have.has(n) && !src.includes(`${n}(`) && !src.includes(`${n} =`));
    if (!missing.length) break;
  }
  if (missing.length) return null;
  const out = pagePath(indexPath, cap);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `<!-- wiki: ${cap.id} | source: ${file} | sha1: ${hash(src)} | ${new Date().toISOString()} -->\n# ${cap.name || cap.id}\n\n${page}\n`);
  return out;
}

/** The page for a capability if it exists and its source has not changed since it was written. */
export function readPage(indexPath: string, cap: Capability, cwd?: string): string | null {
  const p = pagePath(indexPath, cap); if (!existsSync(p)) return null;
  const text = readFileSync(p, "utf8");
  const m = text.match(/^<!-- wiki: .*? \| source: (.*?) \| sha1: (\w+)/);
  const file = m?.[1] ?? capFile(cap, cwd);
  try { if (!file || !m || hash(readFileSync(file, "utf8")) !== m[2]) return null; } catch { return null; }
  return text.replace(/^<!--.*?-->\n/, "");
}

/** Wiki pages for the strongest matched modules, within a character budget, for a card's prompt. */
export function wikiBlock(indexPath: string, caps: readonly Capability[], o: { cwd?: string; budget?: number; max?: number } = {}): string {
  const pages: string[] = []; let left = o.budget ?? 6000;
  for (const cap of caps.filter((c) => c.kind === "module").slice(0, o.max ?? 3)) {
    const p = readPage(indexPath, cap, o.cwd); if (!p || p.length > left) continue;
    const file = capFile(cap, o.cwd);
    pages.push(`### ${cap.id}\nsource: ${file}\n${p.trim()}`); left -= p.length;
  }
  return pages.length ? `CAPABILITY WIKI (how to reuse the ready tools above, written from their code and tests: read these instead of the whole files, then copy and adapt):\n\n${pages.join("\n\n")}` : "";
}
