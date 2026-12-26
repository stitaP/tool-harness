/** node --test website/test/site.test.mjs   A stand-in for Firebase enforces the same access rule as firestore.rules. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { test, after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { render } from "../md.mjs";
import { guides, guideIds } from "../guides.mjs";
import { link, prepare, source } from "../publish-guides.mjs";
import { startFake } from "./fake-firebase.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "..", ".."), dir = mkdtempSync(join(tmpdir(), "stitap-site-")), OUT = join(dir, "site");
let fake;
before(async () => { fake = await startFake(); const r = spawnSync(process.execPath, [join(HERE, "..", "build.mjs"), "--test", fake.url], { env: { ...process.env, SITE_OUT: OUT }, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); });
after(() => fake.close());
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const html = () => walk(OUT).filter((f) => f.endsWith(".html"));

test("markdown: text is escaped, unsafe links are dropped, pipes in code stay in one cell", () => {
  const { html: h } = render("# T <script>x</script>\n\n[a](javascript:alert(1)) `<b>` **b**\n\n| a | b |\n|---|---|\n| `x|y` | z |\n\n1. one\n   - in\n2. two");
  assert.ok(!/<script|javascript:|<b>/.test(h)); assert.match(h, /<td><code>x\|y<\/code><\/td><td>z<\/td>/); assert.match(h, /<ol><li>one\s*<ul><li>in<\/li><\/ul><\/li><li>two<\/li><\/ol>/);
});
test("every public link and anchor points at something that exists", () => {
  for (const f of html()) for (const [, h] of readFileSync(f, "utf8").replace(/<script[\s\S]*?<\/script>/g, "").matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:)/.test(h) || f.endsWith("404.html")) continue;
    const [p, at] = h.split("#"); if (at && guideIds.has(at.split("/")[0])) { assert.ok(f.includes("guides") || p === "guides/", h); continue; }
    const t = p ? normalize(join(dirname(f), p)) : f; assert.ok(existsSync(t), `${f}: ${h}`); if (at) assert.ok(readFileSync(t, "utf8").includes(`id="${at}"`), `${f}: #${at}`);
  }
});
test("search basics: one h1, a unique title and description, canonical, valid structured data, sitemap", () => {
  const titles = new Set(), map = readFileSync(join(OUT, "sitemap.xml"), "utf8");
  for (const f of html()) {
    const s = readFileSync(f, "utf8"); if (s.includes('http-equiv="refresh"')) continue;   // an old address that sends visitors on
    const t = s.match(/<title>(.*?)<\/title>/)[1], d = s.match(/name="description" content="(.*?)"/)[1];
    assert.ok(!titles.has(t), t); titles.add(t); assert.ok(d.length > 20 && d.length < 215, `${f} description ${d.length}`); assert.equal(s.match(/<h1/g).length, 1, f);
    for (const [, j] of s.matchAll(/ld\+json">([\s\S]*?)<\/script>/g)) assert.ok(JSON.parse(j)["@type"]);
    if (!f.endsWith("404.html")) assert.ok(map.includes(`<loc>${s.match(/canonical" href="(.*?)"/)[1]}</loc>`), f);
  }
  const faq = JSON.parse(readFileSync(join(OUT, "faq.html"), "utf8").match(/ld\+json">(.*FAQPage[\s\S]*?)<\/script>/)[1]); assert.equal(faq.mainEntity.length, 9); assert.ok(faq.mainEntity.every((q) => q.acceptedAnswer.text.length > 30));
});
test("no guide text reaches the public site", () => {
  const all = walk(OUT).filter((f) => !f.endsWith(".png")).map((f) => readFileSync(f, "utf8")).join("\n");
  for (const id of guideIds) { if (!source(id) || id === "getting-started") continue; const lines = readFileSync(source(id), "utf8").split("\n").filter((l) => l.length > 90 && !l.includes("](") && !/^\s*https?:\S+$/.test(l)); for (const l of lines) assert.ok(!all.includes(l), `${id}: ${l.slice(0, 80)}`); }
});
test("guides render cleanly, fit in one Firestore document, and link to each other", { skip: !source("configuration") && "guide sources are not on this machine" }, () => {
  for (const id of guideIds) {
    const { html: h, bytes } = prepare(id); assert.ok(bytes < 1_000_000); assert.ok(!/<script/i.test(h));
    assert.ok(!/```|\u0001/.test(h.replace(/<code>[\s\S]*?<\/code>/g, "")), id);
    for (const [, x] of h.matchAll(/href="([^"]+)"/g)) assert.match(x, /^(https?:|mailto:|#)/, `${id}: ${x}`);
  }
  assert.equal(link("agent-runtime.md#4-automation"), "#agent-runtime/4-automation"); assert.equal(link("../examples/README.md"), "https://github.com/stitaP/buildbanyan/blob/main/examples/README.md");
});
test("publishing: stored guides are closed to visitors and open to a signed-up reader", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const sa = join(dir, "sa.json"); writeFileSync(sa, JSON.stringify({ client_email: "x@test", private_key: privateKey, project_id: "test-project" }));
  const { spawn } = await import("node:child_process"), id = source("swarm") ? "swarm" : "getting-started";
  const code = await new Promise((r) => spawn(process.execPath, [join(HERE, "..", "publish-guides.mjs"), "push", id], { env: { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: sa, TEST_API: fake.url }, stdio: "inherit" }).on("exit", r));
  assert.equal(code, 0);
  const url = `${fake.url}/v1/projects/test-project/databases/(default)/documents/guides/${id}`, j = (b) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  assert.equal((await fetch(url)).status, 403); assert.equal((await fetch(url, { headers: { authorization: "Bearer made-up" } })).status, 401);
  const u = await (await fetch(`${fake.url}/v1/accounts:signUp?key=test-key`, j({ email: "a@example.com", password: "long-enough", returnSecureToken: true }))).json();
  assert.equal((await fetch(url, { headers: { authorization: `Bearer ${u.idToken}` } })).status, 200);
  assert.equal((await fetch(url, { method: "PATCH", headers: { authorization: `Bearer ${u.idToken}` }, body: "{}" })).status, 403);
});
test("the access rules in the repository allow signed-in reads only", () => {
  const r = readFileSync(join(ROOT, "website", "firestore.rules"), "utf8"); assert.match(r, /allow read: if request\.auth != null/); assert.match(r, /allow write: if false/); assert.equal(r.match(/\ballow\b/g).length, 2);
});
test("every guide has a moving picture with four to six short steps", async () => {
  const { FLOWS } = await import("../assets/flow.js");
  assert.deepEqual(Object.keys(FLOWS).sort(), [...guideIds].sort());
  for (const [id, steps] of Object.entries(FLOWS)) { assert.ok(steps.length >= 4 && steps.length <= 6, id); for (const s of steps) assert.match(s, /^!?(doc|chat|check|cross|cards|team|tool|loop|find|chip|lock|screen|chart|save|hand|dial):.{3,50}$/, `${id}: ${s}`); }
});

test("the playground page opens the small playground branch, and the home page links to it", () => {
  const page = readFileSync(join(OUT, "playground.html"), "utf8");
  assert.match(page, /href="https:\/\/stackblitz\.com\/github\/stitaP\/buildbanyan\/tree\/playground\?[^"]*" target="_blank" rel="noopener"/);
  assert.match(readFileSync(join(OUT, "index.html"), "utf8"), /href="playground\.html"/);
});

test("the API keys page ends with the playground, after the setup steps", () => {
  const page = readFileSync(join(OUT, "api-keys.html"), "utf8"), at = (x) => { const i = page.indexOf(x); assert.ok(i > 0, x); return i; };
  assert.ok(at("Choose a service") < at("Check and save") && at("Check and save") < at("https://stackblitz.com/github/stitaP/buildbanyan"));
  // the free services on the page are the free ones in the app, with the same link to get a key
  const src = readFileSync(join(ROOT, "agent", "src", "server", "provider-catalog.ts"), "utf8"), free = [...src.matchAll(/key_url: "([^"]+)"[^\n]*plan: "free"/g)].map((m) => m[1]);
  assert.ok(free.length >= 5); for (const u of free) at(u);
});

test("Google and GitHub buttons appear only for providers that are switched on", () => {
  const build = (SIGN_IN) => { const out = join(dir, `idp-${SIGN_IN}`); const r = spawnSync(process.execPath, [join(HERE, "..", "build.mjs")], { env: { ...process.env, SITE_OUT: out, SIGN_IN }, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return [...readFileSync(join(out, "guides", "index.html"), "utf8").matchAll(/data-idp="([^"]+)"/g)].map((m) => m[1]); };
  assert.deepEqual(build(""), []); assert.deepEqual(build("google.com"), ["google.com"]); assert.deepEqual(build("google.com,nope"), ["google.com"]);
});

test("the getting started page covers a session, a prompt, an agent and where things are, and home links to it and to GitHub", () => {
  const page = readFileSync(join(OUT, "getting-started.html"), "utf8"), home = readFileSync(join(OUT, "index.html"), "utf8");
  for (const h of ["Start a session", "Write a prompt that works", "Add an agent", "Find finished work", "Find past questions and answers", "Use it on your phone"]) assert.match(page, new RegExp(`<h2[^>]*>[^<]*${h}`), h);
  for (const x of ["~/.stitap/state.db", "~/.stitap/config.yaml", "~/.stitap/files/exports/"]) assert.ok(page.includes(x), x);
  assert.equal((page.match(/<img class="shot"/g) ?? []).length, 2); assert.match(home, /class="btn" href="getting-started.html"/);
  for (const f of [page, home]) assert.match(f, /<header[\s\S]*?class="gh" href="https:\/\/github\.com\/stitaP\/buildbanyan"[\s\S]*?<\/header>/);
  assert.doesNotMatch(home, /\b\d{3} tools/); assert.match(home, /Shared across your company/);
});

test("home page: four seasons, each with an AI step and a name for every part of the tree", () => {
  const home = readFileSync(join(OUT, "index.html"), "utf8"), names = JSON.parse(/id="seasons">(.*?)<\/script>/s.exec(home)[1]);
  assert.deepEqual([...home.matchAll(/<button type="button"><i>(\w+)<\/i><b>(\w+)<\/b>/g)].map((m) => `${m[1]} ${m[2]}`), ["Spring Plan", "Summer Build", "Autumn Test", "Monsoon Learn"]);
  assert.equal(names.length, 4); for (const n of names) for (const part of ["leaves", "branches", "trunk", "roots"]) assert.equal(n[part].length, 2);
});
