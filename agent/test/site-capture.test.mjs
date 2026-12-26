import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dist } from "./helpers.mjs";

const C = () => import(dist("site/capture.js"));

test("site capture: page names, sitemap paths, static-export file lookup without path traversal", async () => {
  const { pageName, sitemapPaths, siteFile } = await C();
  assert.equal(pageName("/"), "home");
  assert.equal(pageName("/crafts/clay/"), "crafts-clay");
  assert.equal(pageName("/about.html"), "about");
  assert.deepEqual(sitemapPaths("<urlset><url><loc>https://toys.example/</loc></url><url><loc> https://toys.example/clay </loc></url><url><loc>https://toys.example/clay</loc></url></urlset>"), ["/", "/clay"]);
  const root = mkdtempSync(join(tmpdir(), "cap-"));
  writeFileSync(join(root, "index.html"), "home"); writeFileSync(join(root, "about.html"), "a");
  mkdirSync(join(root, "clay")); writeFileSync(join(root, "clay", "index.html"), "c");
  writeFileSync(join(tmpdir(), "secret-cap.txt"), "x");
  assert.equal(siteFile(root, "/"), join(root, "index.html"));
  assert.equal(siteFile(root, "/about"), join(root, "about.html"));
  assert.equal(siteFile(root, "/clay/"), join(root, "clay", "index.html"));
  assert.equal(siteFile(root, "/../secret-cap.txt"), undefined);
  assert.equal(siteFile(root, "/%2e%2e/secret-cap.txt"), undefined);
  assert.equal(siteFile(root, "/missing"), undefined);
});

test("site capture: a folder is served locally and every sitemap page gets pictures (real browser when installed)", async (t) => {
  const { captureSite, serveFolder } = await C();
  const root = mkdtempSync(join(tmpdir(), "cap-site-"));
  writeFileSync(join(root, "index.html"), "<title>Home</title><h1>Home</h1><a href='/clay'>Clay</a>");
  mkdirSync(join(root, "clay")); writeFileSync(join(root, "clay", "index.html"), "<title>Clay</title><h1>Clay toys</h1>");
  writeFileSync(join(root, "sitemap.xml"), "<urlset><url><loc>https://x.example/</loc></url><url><loc>https://x.example/clay</loc></url></urlset>");
  const s = await serveFolder(root);
  const r = await fetch(`${s.origin}/clay`); assert.equal(r.status, 200); assert.match(await r.text(), /Clay toys/);
  assert.equal((await fetch(`${s.origin}/nope`)).status, 404);
  await s.close();
  const { loadPlaywright } = await import(dist("tools/webtest.js"));
  try { await loadPlaywright(); } catch { t.skip("playwright not installed"); return; }
  const out = join(root, "..", `caps-${Date.now()}`);
  const res = await captureSite(root, { out, video: true });
  assert.deepEqual(res.shots.map((x) => [x.page, x.title, !!x.error]), [["/", "Home", false], ["/clay", "Clay", false]]);
  for (const f of ["home-desktop.png", "home-phone.png", ...(res.shots[0].video ? ["home-scroll.webm"] : []), "clay-desktop.png", "index.md"]) assert.ok(existsSync(join(out, f)), f);
  assert.match(readFileSync(join(out, "index.md"), "utf8"), /\| \/clay \| Clay \| clay-desktop\.png/);
});
