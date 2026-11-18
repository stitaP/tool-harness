/**
 * Site board: a website spec becomes one kanban card per page, written by code, not planned by a model.
 * Each card: the page's content file and HTML file, a test command the harness writes (the site checker on that page),
 * and a narrow tool set (site_content, site_build, read_file, terminal) so a small model never searches for tools.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "../kanban/board.js";
import { describeRequires, pageSchemaFor, saveSite, scaffoldSite, siteFromSpec, type PageSpec, type SiteInfo } from "./static-site.js";

export const SITE_TOOLS = ["site_content", "site_build", "read_file", "terminal"];

export interface SiteBoardOptions { spec: string; project: string; board?: string; facts?: string }
export interface SiteBoardResult { board: string; cards: string[] }

/** What the spec says about one page: the line of its "Pages" list that names the file (or nothing). */
export function pageLine(spec: string, file: string): string {
  const line = spec.split("\n").find((l) => l.includes(`\`${file}\``) || l.includes(file));
  return line ? line.replace(/^\s*\d+\.\s*/, "").trim() : "";
}

function cardBody(site: SiteInfo, page: PageSpec, project: string, specRel: string, factsRel: string, spec: string): string {
  const { slug, file } = page;
  const what = page.about || pageLine(spec, file) || (slug === "sources" ? "every source used, grouped by page" : `the ${slug} page`);
  const fields = Object.keys(pageSchemaFor(site, page).properties).join(", ");
  const needs = describeRequires(site, page);
  return [
    `PAGE: ${file} — ${what}`,
    "",
    "STEPS (use only these tools: site_content, site_build, read_file, terminal)",
    `1. read_file ${specRel} (the "Pages" list and the requirements) and ${factsRel} (the only facts you may use).`,
    slug === "sources"
      ? `2. site_content action=write site=${project} page=sources data=<JSON with title, description, h1, intro, sections>. The links are added by the harness from every page's sources; list topics still without a source as bullets under a section "Pending research".`
      : `2. site_content action=write site=${project} page=${slug} data=<JSON with ${fields}>. Every sources url must be copied from ${factsRel}. A topic with no fact there goes in a bullet "Not yet sourced: <topic>".`,
    ...(needs.length ? [`   Required blocks (the site lays them out; you fill the data):`, ...needs.map((n) => `   - ${n}`)] : []),
    "3. If site_content lists problems, fix every one and write again.",
    `4. site_build site=${project}. Fix the problems it lists for ${file} (write the content again), then build again.`,
    `5. terminal: git add content/${slug}.json ${file} && git commit -m "<KEY>: write ${file}".`,
    "",
    "Do not write HTML or CSS by hand: the harness renders the page from the JSON.",
  ].join("\n");
}

export function createSiteBoard(rt: Runtime, o: SiteBoardOptions): SiteBoardResult {
  const project = resolve(o.project);
  const specPath = resolve(o.spec);
  const spec = readFileSync(specPath, "utf8");
  const factsPath = resolve(o.facts ?? join(project, "specs", "research-notes.md"));
  if (!existsSync(factsPath)) throw new Error(`no facts file at ${factsPath} (pass --facts)`);
  const specRel = relative(project, specPath), factsRel = relative(project, factsPath);
  const site = siteFromSpec(spec);
  scaffoldSite(project);
  saveSite(join(project, "content"), site);
  const K = rt.kanban;
  let name = (o.board ?? "Website pages").trim();
  for (let n = 2; K.boards.get(name); n++) name = `${(o.board ?? "Website pages").trim()} (${n})`;
  const b = K.boards.create(name, `One card per page of the site in ${project}. Each page is written as JSON with site_content and rendered and checked by site_build.`, project);
  K.boards.setDraft(b.id, { draft: true, project });
  const epic = K.create({ title: "Website pages", type: "epic", status: "backlog", board: b.id, cwd: project, spec: specRel, body: `GOAL: every page of ${specRel} passes tests/check_site.py.` });
  const keys: string[] = [epic.key!];
  const pageCards: Card[] = [];
  let prio = site.pages.length * 10;
  const contentPages = site.pages.filter((p) => p.slug !== "sources");
  const sourcesPage = site.pages.find((x) => x.slug === "sources");
  for (const p of [...contentPages, ...(sourcesPage ? [sourcesPage] : [])]) {
    const isSources = p.slug === "sources";
    // the page must be rendered from real content (no placeholder mark), then pass the site checker
    const notPlaceholder = (files: string[]) => files.map((f) => `! grep -q stitap-placeholder ${f}`).join(" && ");
    const test = isSources
      ? `${notPlaceholder(site.pages.map((x) => x.file))} && python3 -I tests/check_site.py ${site.pages.map((x) => x.file).join(" ")} --sources`
      : `${notPlaceholder([p.file])} && python3 -I tests/check_site.py ${p.file}`;
    const c = K.create({
      title: `Write the ${p.nav.toLowerCase()} page (${p.file})`, type: "task", kind: "story", status: "backlog", board: b.id, parent: epic.key, cwd: project, spec: specRel,
      priority: prio, depends_on: isSources ? pageCards.map((x) => x.id) : [],
      files: [`content/${p.slug}.json`, p.file], test_cmd: test, tools: SITE_TOOLS,
      acceptance: [`content/${p.slug}.json passes site_content (schema and source URLs)`, ...describeRequires(site, p).map((n) => `has the block ${n}`), `\`${test}\` exits 0`],
      summary: `Write ${p.file} as content JSON; the harness renders and checks it.`,
      body: cardBody(site, p, project, specRel, factsRel, spec),
    });
    pageCards.push(c); keys.push(c.key!); prio -= 10;
  }
  return { board: name, cards: keys };
}
