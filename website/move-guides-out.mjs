#!/usr/bin/env node
/**
 * Take the gated guides out of the public repository, once they are safely stored.
 *
 *   node website/move-guides-out.mjs            show what would change
 *   node website/move-guides-out.mjs --apply    do it
 *
 * Every guide in docs/ is compared with its stored copy first; one difference stops the move. Files are moved to
 * website/members/ (ignored by git), not deleted. Older versions stay in the git history.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guideIds } from "./guides.mjs";
import { client, prepare } from "./publish-guides.mjs";
import { site } from "./site.config.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), ".."), apply = process.argv.includes("--apply");
const moving = [...guideIds].filter((id) => existsSync(join(REPO, "docs", `${id}.md`)));
const clash = moving.filter((id) => existsSync(join(REPO, "website/members", `${id}.md`)));
if (clash.length) { console.error(`also in website/members, settle these first: ${clash.join(", ")}`); process.exit(1); }
if (apply) {
  const stop = (e) => { console.error(`error: ${e.message}. Nothing was moved.`); process.exit(1); };
  const db = await client().catch(stop);
  for (const id of guideIds) if ((await db(id).catch(stop)).markdown !== prepare(id).markdown) { console.error(`${id}: the stored copy differs. Run publish-guides.mjs push first. Nothing was moved.`); process.exit(1); }
}
const url = (id, at) => `${site.url}/guides/#${id}${at ? `/${at}` : ""}`;
const files = execFileSync("git", ["ls-files", "--", "*.md", "agent/scripts", "agent/src", "src/components"], { cwd: REPO, encoding: "utf8" }).split("\n").filter((f) => f && existsSync(join(REPO, f)) && !/^(docs\/|vendor\/|website\/|examples\/[^/]+\/)/.test(f));
for (const f of files) {
  const p = join(REPO, f), old = readFileSync(p, "utf8");
  let s = old.replace(/\]\((?:\.\.\/|\.\/)*docs\/([\w-]+)\.md(?:#([\w-]+))?\)/g, (m, id, at) => (guideIds.has(id) ? `](${url(id, at)})` : m)).replace(/\]\((?:\.\.\/|\.\/)*docs\/README\.md\)/g, `](${site.url}/guides/)`);
  if (f === "agent/scripts/gen-tool-catalog.mjs") s = s.replace("docs/tool-catalog.md from", "website/members/tool-catalog.md from").replace("../../docs/tool-catalog.md", "../../website/members/tool-catalog.md");
  else if (!f.endsWith(".md")) s = s.replace(/docs\/([\w-]+)\.md/g, (m, id) => (guideIds.has(id) ? url(id) : m));
  if (s !== old) { console.log(`  links  ${f}`); if (apply) writeFileSync(p, s); }
}
for (const id of moving) { console.log(`  move   docs/${id}.md`); if (apply) renameSync(join(REPO, "docs", `${id}.md`), join(REPO, "website/members", `${id}.md`)); }
const index = `# stitaP documentation\n\nThe documentation is on the website: **[${site.url}](${site.url}/)**\n\nInstalling, running a GGUF file and the overview pages are open to everyone. The full guides open after a\n[free sign-up](${site.url}/guides/).\n`;
console.log("  index  docs/README.md"); if (apply) writeFileSync(join(REPO, "docs/README.md"), index);
console.log(apply ? `Moved ${moving.length} guides. Now run: npm run agent:build` : `\nNothing changed. ${moving.length} guides would move. Add --apply to do it.`);
