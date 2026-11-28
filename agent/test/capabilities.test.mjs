// Reuse before rebuilding: the capability matcher, index, harvest, reuse gate, the capability and adopt tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { setup, call, dist, story } from "./helpers.mjs";

const caps = await import(dist("kanban/capabilities.js"));
const tools = await import(dist("tools/capability.js"));

const store = caps.storeCaps([
  { id: "maps.geofence", name: "Geofence", category: "maps", description: "Create and check geographic boundary zones", parameters: [{ name: "action", type: "string", required: true }] },
  { id: "notify.send", name: "Send notification", category: "notify", description: "Dispatch notifications with alert severity, delivery channels and quiet hours" },
  { id: "ecom.send_notification", name: "Send notification", category: "ecom", description: "Order notification: delivery update, delay alert" },
  { id: "os.notify", name: "Notify", category: "os", description: "Send a desktop notification alert" },
  { id: "collab.ot.transform", name: "OT transform", category: "collab", description: "Resolve operational transform conflicts" },
  { id: "fin.calc.emi", name: "EMI calculator", category: "finance", description: "Loan EMI schedule" },
]);

test("capWords folds plurals and a final -e the same way on both sides", () => {
  assert.deepEqual(caps.capWords("Add Traccar geofences"), ["traccar", "geofenc"]);
  assert.ok(caps.capWords("store:maps.geofence").includes("geofenc"));
  assert.deepEqual(caps.capWords("shipping fee rule"), ["shipp", "rul"], "a 4-letter word survives the -e fold");
});

test("matcher: the tool the card's title names wins over tools that share passing words (US0185 → maps.geofence)", () => {
  const body = "geofences and alerts for factory, vendor pickup and delivery points; notification channel preferences; operational events";
  const m = caps.matchCapabilities(body, store, { title: "Add Traccar geofences and alerts for fleet operations" });
  assert.equal(m[0].cap.id, "store:maps.geofence");
  assert.ok(!m.some((x) => x.cap.id === "store:collab.ot.transform"), "a one-word body match ('operational') is not enough for a store tool");
  assert.ok(!m.some((x) => x.cap.id === "store:fin.calc.emi"));
  assert.match(m[0].cap.how, /use_tool\(\{"name": "store:maps.geofence", "arguments": \{"action": <string>\}\}\)/);
});

test("matcher: per-kind and total limits, and nothing for an unrelated card", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `module:src/route${i}.ts`, kind: "module", name: `route${i}`, summary: "route planning for the fleet", keywords: ["rout", "fleet"], source: `src/route${i}.ts` }));
  const m = caps.matchCapabilities("plan fleet routes", many, { title: "Plan fleet routes", perKind: 3, max: 6 });
  assert.equal(m.length, 3);
  assert.deepEqual(caps.matchCapabilities("bake cookies with jaggery", store, { title: "Cookie recipe" }), []);
});

test("packCaps and projectModuleCaps read the project's service packs and modules (not tests)", () => {
  const d = mkdtempSync(join(tmpdir(), "caps-"));
  mkdirSync(join(d, "harness", "packs", "fleet-traccar"), { recursive: true });
  writeFileSync(join(d, "harness", "packs", "fleet-traccar", "README.md"), "# Fleet Traccar Harness Pack (US0152)\n\n## What this pack is for\n\nSelf-hosted Traccar server for live vehicle tracking.\n\n## Versions\n- 6.17.0\n");
  mkdirSync(join(d, "src")); mkdirSync(join(d, "tests"));
  writeFileSync(join(d, "src", "routes.ts"), "/**\n * Charging-aware routes for the EV fleet. More text.\n */\nexport function planRoute() { return 1; }\nexport const ROAD_FACTOR = 1.3;\n");
  writeFileSync(join(d, "tests", "routes.test.ts"), "export function helper() {}\n");
  execFileSync("git", ["init", "-q"], { cwd: d }); execFileSync("git", ["add", "-A"], { cwd: d });
  const p = caps.packCaps(d);
  assert.equal(p[0].id, "pack:fleet-traccar");
  assert.equal(p[0].name, "Fleet Traccar Harness Pack");
  assert.match(p[0].summary, /^Self-hosted Traccar server/);
  const mods = caps.projectModuleCaps(d);
  assert.deepEqual(mods.map((m) => m.id), ["module:src/routes.ts"]);
  assert.equal(mods[0].summary, "Charging-aware routes for the EV fleet.");
  assert.deepEqual(mods[0].exports, ["planRoute", "ROAD_FACTOR"]);
});

test("index: save merges by id, adds up uses, and survives a missing file", () => {
  const d = mkdtempSync(join(tmpdir(), "idx-"));
  const path = join(d, "sub", "capabilities.json");
  assert.deepEqual(caps.loadIndex(path).caps, []);
  caps.saveIndex(path, [{ id: "module:a.ts", kind: "module", name: "a", summary: "A", keywords: [], source: "a.ts" }]);
  caps.saveIndex(path, [{ id: "module:a.ts", kind: "module", name: "a", summary: "A2", keywords: [], source: "a.ts" }], { touch: ["module:a.ts"] });
  const idx = caps.loadIndex(path);
  assert.equal(idx.caps.length, 1); assert.equal(idx.caps[0].summary, "A2"); assert.equal(idx.caps[0].uses, 1);
  assert.ok(idx.caps[0].last_used);
});

test("duplicateExports: a new file re-exporting two names of an existing module is a duplicate; generic names are not", () => {
  const old = { id: "module:src/routes.ts", kind: "module", name: "routes", summary: "", keywords: [], source: "src/routes.ts", exports: ["planRoute", "roadKm", "validate"] };
  const dup = { id: "module:src/routing.ts", kind: "module", name: "routing", summary: "", keywords: [], source: "src/routing.ts", exports: ["planRoute", "roadKm"] };
  const fine = { ...dup, id: "module:src/x.ts", exports: ["planRoute", "validate"] };
  assert.deepEqual(caps.duplicateExports(dup, [old]).map((x) => x.names), [["planRoute", "roadKm"]]);
  assert.deepEqual(caps.duplicateExports(fine, [old]), []);
});

test("readyToolsBlock tells the worker exactly how to use each tool", () => {
  const b = caps.readyToolsBlock([{ cap: store[0], hits: ["geofenc"] }]);
  assert.match(b, /^READY TOOLS \(found for this card — reuse them before writing new code\):/);
  assert.match(b, /- store:maps\.geofence — Tool Store tool: Create and check geographic boundary zones \[matches: geofenc\]\n  use: use_tool/);
  assert.equal(caps.readyToolsBlock([]), "");
});

test("board: a card gets READY TOOLS in its prompt, a doctor note for a file a ready tool covers, and use_tool in a narrow tool list", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    mkdirSync(join(t.work, "harness", "packs", "routing-vroom-osrm"), { recursive: true });
    writeFileSync(join(t.work, "harness", "packs", "routing-vroom-osrm", "README.md"), "# Routing VROOM OSRM Pack\n\n## What this pack is for\n\nVROOM route optimiser with OSRM roads for daily delivery routes.\n");
    const c = story(K, { title: "Plan daily delivery routes with VROOM", cwd: t.work, test_cmd: "true", files: ["src/routePlanner.ts"], tools: ["terminal", "write_file"] });
    const m = await K.matchReuse(K.get(c.key));
    assert.ok(m.reuse.some((r) => r.id === "pack:routing-vroom-osrm"), JSON.stringify(m.reuse.map((r) => r.id)));
    assert.ok(m.tools.includes("capability"));
    const p = K["buildPrompt"](m);
    assert.match(p, /READY TOOLS[\s\S]*pack:routing-vroom-osrm — service pack: VROOM route optimiser[\s\S]*use: configure the pack in harness\/packs\/routing-vroom-osrm/);
    assert.match(p, /CARD DOCTOR[\s\S]*src\/routePlanner\.ts does not exist yet, and [^\n]*pack:routing-vroom-osrm[^\n]* already cover/);
    assert.doesNotMatch(p, /store:ecom\.daily_report/, "a one-word match on a common word is not shown");
  } finally { await t.close(); }
});

test("board: a finished card's modules are harvested into the project and shared index, with its check; the reuse gate warns on a copy", async () => {
  const t = await setup();
  try {
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    mkdirSync(join(t.work, "src"));
    writeFileSync(join(t.work, "src", "routes.mjs"), "/** Routes for the fleet. */\nexport function planRoute(s) { return s; }\nexport function roadKm(a, b) { return a + b; }\n");
    g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "Pickup planner", cwd: t.work, test_cmd: "true", files: ["src/pickup.mjs"] });
    writeFileSync(join(t.work, "src", "pickup.mjs"), "/** Pickup planning on top of routes. */\nexport function planRoute(s) { return s; }\nexport function roadKm(a, b) { return a + b; }\nexport function schedulePickup(p) { return p; }\n");
    g("add", "-A"); g("commit", "-qm", `${c.key}: pickup planner`);
    const r = await K.complete(c.key, "worker");
    assert.equal(r.passed, true, r.detail);
    const card = K.get(c.key);
    assert.ok(card.comments.some((x) => /Reuse note \(not blocking\)[\s\S]*src\/pickup\.mjs exports planRoute, roadKm, which src\/routes\.mjs already exports/.test(x.text)));
    const local = caps.loadIndex(join(t.work, ".stitap", "capabilities.json")).caps;
    assert.deepEqual(local.map((x) => [x.id, x.test, x.origin.card]), [["module:src/pickup.mjs", "true", c.key]]);
    const shared = caps.loadIndex(K.globalIndex()).caps;
    assert.ok(shared.some((x) => x.id.endsWith("/src/pickup.mjs") && x.project));
    assert.ok(card.comments.some((x) => /Recorded 1 reusable module/.test(x.text)));
  } finally { await t.close(); }
});

test("board: reuse_gate block sends a copying card back", async () => {
  const t = await setup("kanban:\n  reuse_gate: block\n");
  try {
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    mkdirSync(join(t.work, "src"));
    writeFileSync(join(t.work, "src", "routes.mjs"), "export function planRoute(s) { return s; }\nexport function roadKm(a, b) { return a + b; }\n");
    g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "Copy", cwd: t.work, test_cmd: "true", files: ["src/copy.mjs"] });
    writeFileSync(join(t.work, "src", "copy.mjs"), "export function planRoute(s) { return s; }\nexport function roadKm(a, b) { return a + b; }\n");
    g("add", "-A"); g("commit", "-qm", `${c.key}: copy`);
    const r = await K.complete(c.key, "worker");
    assert.equal(r.passed, false);
    assert.match(r.detail, /^duplicates src\/routes\.mjs/);
  } finally { await t.close(); }
});

test("capability tool: call runs a finished module's exported function by name; search and record work", async () => {
  const t = await setup();
  try {
    mkdirSync(join(t.work, "src"));
    writeFileSync(join(t.work, "src", "fees.mjs"), "/** Shipping fee rule. */\nexport function shippingFee(total) { return total > 599 ? 0 : 60; }\n");
    t.mock.script([
      { tool_calls: [call("capability", { action: "call", target: "src/fees.mjs", fn: "shippingFee", args: [450] })] },
      { tool_calls: [call("capability", { action: "record", target: "src/fees.mjs" })] },
      { tool_calls: [call("capability", { action: "search", query: "shipping fee rule" })] },
      { tool_calls: [call("capability", { action: "call", target: "../outside.mjs", fn: "x" })] },
      { content: "done" },
    ]);
    const s = t.rt.createSession({ source: "cli", cwd: t.work });
    await t.rt.send(s.id, "use it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(outs[0], /(^|\n)60(\n|$)/);
    assert.match(outs[1], /^recorded module:src\/fees\.mjs: Shipping fee rule\.; exports shippingFee/);
    assert.match(outs[2], /module:src\/fees\.mjs \[module\] Shipping fee rule\./);
    assert.match(outs[3], /^error: \.\.\/outside\.mjs is not a file in this project/);
  } finally { await t.close(); }
});

test("callCommand quotes safely and refuses a non-identifier function name", () => {
  assert.throws(() => tools.callCommand("/p/a.ts", "x; rm -rf /", []), /not a function name/);
  const py = tools.callCommand("/p/it's.py", "run_it", [{ a: "b'c" }]);
  assert.match(py, /^python3 -c '/);
  assert.ok(py.includes(`'/p/it'\\''s.py'`));
});

test("adopt: licences are checked against the allowed list; the install command is pinned", async () => {
  assert.equal(tools.licenseAllowed("MIT"), true);
  assert.equal(tools.licenseAllowed("(MIT OR GPL-3.0)"), true);
  assert.equal(tools.licenseAllowed("GPL-3.0"), false);
  assert.equal(tools.licenseAllowed("MIT AND GPL-3.0"), false);
  assert.equal(tools.licenseAllowed("Apache Software License"), true);
  assert.equal(tools.licenseAllowed(undefined), false);
  assert.equal(tools.installCommand({ ecosystem: "npm", name: "ngeohash", version: "0.6.3", summary: "" }), "npm install --save-exact ngeohash@0.6.3");
  assert.equal(tools.installCommand({ ecosystem: "pypi", name: "shapely", version: "2.0.6", summary: "" }), "python3 -m pip install shapely==2.0.6");
  assert.match(tools.installCommand({ ecosystem: "github", name: "Project-OSRM/osrm-backend", version: "v5.27.1", summary: "" }), /^git clone --depth 1 --branch v5\.27\.1 https:\/\/github\.com\/Project-OSRM\/osrm-backend\.git vendor\/osrm-backend$/);
  const fake = async (url) => ({ ok: true, status: 200, json: async () => url.includes("/-/v1/search")
    ? { objects: [{ package: { name: "point-in-polygon", version: "1.1.0", license: "MIT", description: "point in polygon", links: {} } }] }
    : { name: "point-in-polygon", version: "1.1.0", license: "MIT", description: "point in polygon" } });
  const r = await tools.searchPackages("npm", "geofence polygon", fake);
  assert.deepEqual(r.map((p) => [p.name, p.version, p.license]), [["point-in-polygon", "1.1.0", "MIT"]]);
  assert.equal((await tools.packageInfo("npm", "point-in-polygon", fake)).license, "MIT");
});

test("harvestDone backfills the index from cards already done", async () => {
  const t = await setup();
  try {
    mkdirSync(join(t.work, "src"));
    writeFileSync(join(t.work, "src", "upi.mjs"), "/** UPI links. */\nexport function upiLink(a) { return a; }\n");
    const K = t.rt.kanban;
    const c = story(K, { title: "UPI", cwd: t.work, test_cmd: "true", files: ["src/upi.mjs", "config/upi.json"] });
    K.update(c.id, { status: "done" });
    assert.deepEqual(K.harvestDone(), { cards: 1, modules: 1 });
    const idx = caps.loadIndex(join(t.work, ".stitap", "capabilities.json")).caps;
    assert.deepEqual(idx.map((x) => [x.id, x.origin.card, x.origin.by]), [["module:src/upi.mjs", c.key, "backfill"]]);
  } finally { await t.close(); }
});

test("example projects: their modules and packs are copy-from ready tools, with the card and check that built them", () => {
  const root = mkdtempSync(join(tmpdir(), "examples-"));
  const ex = join(root, "bakery");
  mkdirSync(join(ex, "src"), { recursive: true }); mkdirSync(join(ex, "services", "utr-ocr"), { recursive: true });
  mkdirSync(join(ex, "harness", "packs", "fleet-traccar"), { recursive: true }); mkdirSync(join(ex, ".stitap")); mkdirSync(join(ex, "tests"));
  writeFileSync(join(ex, "src", "notify.ts"), "/**\n * Order updates to customers on free channels first.\n *\n * - telegram FREE bot; email FREE.\n */\nexport function messageFor() {}\nexport class Notifier {}\n");
  writeFileSync(join(ex, "services", "utr-ocr", "ocr.py"), '"""Read a UPI payment screenshot and pull out the UTR."""\ndef parse(lines):\n    return {}\n');
  writeFileSync(join(ex, "tests", "notify.test.ts"), "export function helper() {}\n");
  writeFileSync(join(ex, "harness", "packs", "fleet-traccar", "README.md"), "# Fleet Traccar pack\n\n## What this pack is for\n\nLive vehicle tracking.\n");
  writeFileSync(join(ex, ".stitap", "capabilities.json"), JSON.stringify({ version: 1, caps: [{ id: "module:src/notify.ts", kind: "module", name: "notify", summary: "", keywords: [], source: "src/notify.ts", test: "node --test tests/notify.test.ts", origin: { card: "US0300", at: "2026-11-24" } }] }));
  const all = caps.exampleCaps([root]);
  assert.deepEqual(all.map((c) => c.id).sort(), ["example-pack:bakery/fleet-traccar", "example:bakery/services/utr-ocr/ocr.py", "example:bakery/src/notify.ts"]);
  const n = all.find((c) => c.id.endsWith("notify.ts"));
  assert.equal(n.test, "node --test tests/notify.test.ts"); assert.equal(n.origin.card, "US0300");
  assert.match(n.how, /^copy .*bakery\/src\/notify\.ts into this project .*US0300/);
  // words past the first sentence of the top comment count ("telegram"), and short acronyms do (UTR, OCR)
  assert.equal(caps.matchCapabilities("Send order updates by Telegram", all, { title: "Customer messages" })[0].cap.id, "example:bakery/src/notify.ts");
  assert.equal(caps.matchCapabilities("OCR reads the UTR", all, { title: "Payment screenshot" })[0].cap.id, "example:bakery/services/utr-ocr/ocr.py");
  assert.match(caps.readyToolsBlock([{ cap: n, hits: ["telegram"] }]), /from example project bakery/);
  // a project never gets itself back as an example
  assert.equal(caps.exampleCaps([root], ex).length, 0);
  assert.ok(caps.capWords("the UTR and the QR").includes("utr")); assert.ok(!caps.capWords("the and for").length);
});
