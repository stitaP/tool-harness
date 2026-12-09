// Fixes from watching the cookie board: hollow checks, searches outside the project, a time budget per attempt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup, call, dist, story } from "./helpers.mjs";

test("hollowCheck: an always-True health function and an exists-only script are hollow; a real check is not", async () => {
  const { hollowCheck } = await import(dist("kanban/hollow.js"));
  const d = mkdtempSync(join(tmpdir(), "hollow-"));
  mkdirSync(join(d, "t"));
  // like US0151: content checks plus a site-health function that just returns True
  writeFileSync(join(d, "t", "site.py"), [
    "import sys", "def read_file(p):", "    with open(p) as f:", "        return f.read()",
    "def check_compose():", "    return 'erpnext:v16' in read_file('c.yml')",
    "def check_site_healthy() -> bool:", "    # the live check runs on the server", "    return True",
    "sys.exit(0)"].join("\n"));
  // like US0156: only tests that files exist
  writeFileSync(join(d, "t", "build.py"), [
    "import os, sys", "def check_file(p):", "    return os.path.isfile(p) and os.path.getsize(p) > 0",
    "ok = check_file('a.md') and check_file('e2e_order_flow.py')", "sys.exit(0 if ok else 1)"].join("\n"));
  // a real check: reads content and compares
  writeFileSync(join(d, "t", "real.py"), [
    "import json, sys", "def check_catalog():", "    data = json.load(open('catalog.json'))", "    return len(data['skus']) == 6",
    "sys.exit(0 if check_catalog() else 1)"].join("\n"));
  writeFileSync(join(d, "t", "real.mjs"), "import { readFileSync } from 'node:fs';\nfunction checkIt() { return readFileSync('a').length > 0; }\n");
  writeFileSync(join(d, "t", "fake.mjs"), "function checkHealth() {\n  // later\n  return true;\n}\n");

  const site = hollowCheck(d, "python3 t/site.py");
  assert.equal(site.length, 1);
  assert.match(site[0], /check_site_healthy\(\) always passes/);
  assert.match(hollowCheck(d, "python3 t/build.py --check").join(), /only checks that files exist/);
  assert.deepEqual(hollowCheck(d, "python3 t/real.py"), []);
  assert.deepEqual(hollowCheck(d, "node t/real.mjs"), []);
  assert.match(hollowCheck(d, "node t/fake.mjs").join(), /checkHealth\(\) always passes/);
  assert.deepEqual(hollowCheck(d, "pytest erpnext/crm -q"), []);          // folders and test runners are left alone
});

test("kanban: a card whose own check is hollow does not pass its tests", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    writeFileSync(join(t.work, "check.py"), "import sys\ndef check_server_running():\n    return True\nsys.exit(0)\n");
    const c = story(K, { title: "Install server", cwd: t.work, test_cmd: "python3 check.py", writes_tests: true });
    const r = await K.runTests(c.key);
    assert.equal(r.code, 1);
    assert.match(r.output, /HOLLOW CHECK[\s\S]*check_server_running\(\) always passes/);
    // the same check written by the owner (provided tests) is not second-guessed
    const p = story(K, { title: "Provided", cwd: t.work, test_cmd: "python3 check.py", writes_tests: false });
    assert.equal((await K.runTests(p.key)).code, 0);
  } finally { await t.close(); }
});

test("outsideSearches: recursive searches of folders outside the project are found; inside ones are fine", async () => {
  const { outsideSearches } = await import(dist("loop/agent.js"));
  const root = mkdtempSync(join(tmpdir(), "proj-"));
  mkdirSync(join(root, "src"));
  const home = process.env.HOME;
  assert.deepEqual(outsideSearches(`grep -rln "not built yet" ${home}/Documents`, root), [join(home, "Documents")]);
  assert.deepEqual(outsideSearches(`find ${home} -path "*erpnext*" -name "*.py"`, root), [home]);
  assert.deepEqual(outsideSearches(`grep -rn "brand" src`, root), []);
  assert.deepEqual(outsideSearches(`cd ${root} && find . -name "*.ts"`, root), []);
  assert.deepEqual(outsideSearches(`grep -n "x" ${home}/Documents`, root), []);   // not recursive: grep on a folder just errors
  assert.deepEqual(outsideSearches(`cd /tmp && grep -r "x"`, root).length, 1);      // recursive with no path searches the folder it is in
});

test("kanban worker: a terminal search outside the project is refused before it runs", async () => {
  const t = await setup();
  try {
    t.mock.script([{ tool_calls: [call("terminal", { command: `grep -rln "zzz" ${process.env.HOME}/Documents` })] }, { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work });
    await t.rt.send(s.id, "find it");
    const out = t.rt.db.getMessages(s.id).find((m) => m.role === "tool").content;
    assert.match(out, /^error: not run — this searches folders outside the project/);
  } finally { await t.close(); }
});

test("time budget: a run past its deadline stops with a clear note", async () => {
  const t = await setup();
  try {
    t.mock.script([{ tool_calls: [call("terminal", { command: "echo hi" })] }, { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { deadline: Date.now() - 1000 } });
    const r = await t.rt.send(s.id, "work");
    assert.equal(t.mock.requests.length, 0, "no model call after the deadline");
    assert.match(r.final, /time budget for this attempt was used up/);
  } finally { await t.close(); }
});

test("python shim: where only python3 exists, card checks and terminals can still call python", async () => {
  const { toolShims, onPath } = await import(dist("tools/backends.js"));
  const { checkPath } = await import(dist("kanban/board.js"));
  const d = mkdtempSync(join(tmpdir(), "py-"));
  writeFileSync(join(d, "python3"), "#!/bin/sh\necho fake-python3 \"$@\"\n", { mode: 0o755 });
  const path = `${d}:/usr/bin:/bin`;
  const shims = toolShims(path);
  assert.ok(shims && onPath("python", shims), "a python link is made");
  const p = checkPath(mkdtempSync(join(tmpdir(), "proj-")), path);
  assert.ok(p.endsWith(`:${shims}`), "the stand-ins come last, after the real PATH");
  const { execFileSync } = await import("node:child_process");
  assert.match(execFileSync("/bin/sh", ["-c", "python check.py"], { env: { PATH: p }, encoding: "utf8" }), /fake-python3 check\.py/);
  // a PATH that already has python gets no stand-in
  writeFileSync(join(d, "python"), "#!/bin/sh\necho real\n", { mode: 0o755 });
  assert.equal(toolShims(`${d}:/bin`), undefined);
});

test("card facts: the matching spec lines, the files to reuse and the project shape go into the card prompt", async () => {
  const { specFacts, cardWords, factsBlock } = await import(dist("kanban/facts.js"));
  const { execFileSync } = await import("node:child_process");
  const d = mkdtempSync(join(tmpdir(), "facts-"));
  mkdirSync(join(d, "src")); mkdirSync(join(d, "spec"));
  writeFileSync(join(d, "spec", "source.md"), [
    "# Owner data", "",
    "- The FSSAI licence number is not yet confirmed. Treat it as a placeholder:",
    "  show it as \"pending\" on any public page, label or invoice.",
    "- The brand name is decided: Crisp & Crumb Bakes. Keep it in one setting.",
    "- Organic jaggery powder may only be called organic once the supplier certificate is on file.",
    "- Dispatch within 24 hours across India.",
    "## Sources", "[FSSAI](https://example.org/fssai)"].join("\n"));
  writeFileSync(join(d, "src", "legal.ts"), "export const FSSAI_STATUS = \"pending\";\nexport function isPending() { return true; }\n");
  writeFileSync(join(d, "src", "brand.ts"), "export const BRAND_NAME = \"Crisp & Crumb Bakes\";\n");
  writeFileSync(join(d, "package.json"), "{}");
  execFileSync("git", ["init", "-q"], { cwd: d }); execFileSync("git", ["add", "-A"], { cwd: d });
  const card = { title: "Add FSSAI pending legal handling", body: "USER STORY\nAs a compliance owner, I want FSSAI pending shown on invoices and labels.\n\nCONTEXT CAPSULE (read this first)\n- What: FSSAI pending status on public pages, labels and invoices.\n- Where it sits: epic E2 \"Harness tool and business build setup\"\n", files: ["templates/invoices/fssai.html"] };
  const f = specFacts(readSpec(d), cardWords(card));
  assert.equal(f.length, 1);
  assert.match(f[0].text, /FSSAI licence number is not yet confirmed[\s\S]*pending" on any public page, label or invoice/);   // the wrapped bullet stays whole
  const block = factsBlock(d, "spec/source.md", cardWords(card));
  assert.match(block, /FACTS FROM THE SPEC FOR THIS CARD/);
  assert.match(block, /ALREADY BUILT[\s\S]*src\/legal\.ts: FSSAI_STATUS, isPending/);
  assert.doesNotMatch(block, /brand\.ts|example\.org|Dispatch/);
  assert.match(block, /PROJECT SHAPE: .*UI framework in package\.json: none/);
});
import { readFileSync as _rf } from "node:fs";
function readSpec(d) { return _rf(join(d, "spec", "source.md"), "utf8"); }

test("workLog: one line per tool call with how it went, plus the last notes", async () => {
  const { workLog } = await import(dist("loop/compression.js"));
  const msgs = [
    { role: "user", content: "card" },
    { role: "assistant", content: "Reading the spec first.", tool_calls: [{ id: "a", name: "terminal", arguments: JSON.stringify({ command: "grep -n fssai spec.md" }) }] },
    { role: "tool", tool_call_id: "a", content: "exit code: 0\n7: FSSAI placeholder" },
    { role: "assistant", content: null, tool_calls: [{ id: "b", name: "write_file", arguments: JSON.stringify({ path: "src/fssai.ts", content: "x" }) }] },
    { role: "tool", tool_call_id: "b", content: "Created src/fssai.ts" },
    { role: "assistant", content: "Now the check.", tool_calls: [{ id: "c", name: "terminal", arguments: JSON.stringify({ command: "pytest legal -q" }) }] },
    { role: "tool", tool_call_id: "c", content: "exit code: 1\nE   AssertionError: pending" },
  ];
  const log = workLog(msgs);
  assert.match(log, /- terminal `grep -n fssai spec\.md` → ok/);
  assert.match(log, /- write_file src\/fssai\.ts → written/);
  assert.match(log, /- terminal `pytest legal -q` → exit 1: E {3}AssertionError: pending/);
  assert.match(log, /Your last notes: Now the check\./);
});

test("compression with pinned_summary: log makes no model call and keeps the card verbatim", async () => {
  const t = await setup("compression:\n  pinned_summary: log\n  keep_last: 4\n");
  try {
    const s = t.rt.createSession({ source: "kanban", cwd: t.work });
    t.rt.db.addMessage(s.id, { role: "user", content: "Kanban card US0999 (task): Do the thing\n\nFACTS FROM THE SPEC FOR THIS CARD: brand is X" });
    for (let i = 0; i < 8; i++) {
      t.rt.db.addMessage(s.id, { role: "assistant", content: null, tool_calls: [{ id: `c${i}`, name: "terminal", arguments: JSON.stringify({ command: `cat f${i}.md` }) }] });
      t.rt.db.addMessage(s.id, { role: "tool", tool_call_id: `c${i}`, name: "terminal", content: `exit code: 0\nline ${i}` });
    }
    const before = t.mock.requests.length;
    const r = await (await import(dist("loop/compression.js"))).compressSession(t.rt, s.id, { reason: "test" });
    assert.ok(r.ok, r.note);
    assert.equal(t.mock.requests.length, before, "no model call");
    const first = t.rt.db.getMessages(s.id)[0].content;
    assert.match(first, /Work so far \(\d+ tool call/);
    assert.match(first, /the task you were given \(verbatim[\s\S]*FACTS FROM THE SPEC FOR THIS CARD: brand is X/);
  } finally { await t.close(); }
});

test("card prompts: every card of a board starts with the same shared block (the server reuses its cache)", async () => {
  const t = await setup("kanban:\n  worker_web: false\n");
  try {
    const K = t.rt.kanban;
    const a = story(K, { title: "First card", cwd: t.work, test_cmd: "true" });
    const b = story(K, { title: "Second card, different words", cwd: t.work, test_cmd: "true" });
    const pa = K.buildPrompt ? K.buildPrompt(K.get(a.key)) : K["buildPrompt"](K.get(a.key));
    const pb = K["buildPrompt"](K.get(b.key));
    const cut = (p) => p.slice(0, p.indexOf("=== YOUR CARD ==="));
    assert.ok(cut(pa).length > 200, "a shared block comes first");
    assert.equal(cut(pa), cut(pb), "identical up to the card");
    assert.match(cut(pa), /BOARD RULES[\s\S]*PROJECT NOTES/);
  } finally { await t.close(); }
});

test("specTouched: direct reads, greps and recursive searches over the spec's folder count; other files do not", async () => {
  const { specTouched } = await import(dist("loop/agent.js"));
  const d = mkdtempSync(join(tmpdir(), "spec-"));
  mkdirSync(join(d, "design")); mkdirSync(join(d, "src"));
  const spec = join(d, "design", "source.md");
  writeFileSync(spec, "x\n"); writeFileSync(join(d, "src", "a.ts"), "x\n");
  const term = (command) => ({ name: "terminal", arguments: JSON.stringify({ command }) });
  assert.equal(specTouched(term(`grep -n -i "fssai\\|pending" design/source.md`), d, spec), true);
  assert.equal(specTouched(term(`sed -n '180,230p' design/source.md`), d, spec), true);
  assert.equal(specTouched({ name: "read_file", arguments: JSON.stringify({ path: "design/source.md", offset: 30 }) }, d, spec), true);
  assert.equal(specTouched(term(`grep -rn "fssai" .`), d, spec), true);          // a recursive search that includes the spec
  assert.equal(specTouched(term(`grep -rn "fssai" src`), d, spec), false);
  assert.equal(specTouched(term(`cat src/a.ts`), d, spec), false);
});

test("kanban worker: after the spec-reading budget, further spec reads are refused with the facts shown again", async () => {
  const t = await setup();
  try {
    mkdirSync(join(t.work, "design"));
    writeFileSync(join(t.work, "design", "source.md"), "- FSSAI is a placeholder: show pending.\n");
    const g = (p) => ({ tool_calls: [call("terminal", { command: `grep -n "${p}" design/source.md` })] });
    t.mock.script([g("a"), g("b"), g("c"), { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { spec_file: join(t.work, "design", "source.md"), spec_read_budget: 2 } });
    await t.rt.send(s.id, "Kanban card US0999 (task): FSSAI\n\nFACTS FROM THE SPEC FOR THIS CARD (copied from design/source.md):\n- [line 1] FSSAI is a placeholder: show pending.\n\nALREADY BUILT: none");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.doesNotMatch(outs[0], /^error/); assert.doesNotMatch(outs[1], /^error/);
    assert.match(outs[2], /^error: not run — this card may open the spec 2 times[\s\S]*- \[line 1\] FSSAI is a placeholder/);
  } finally { await t.close(); }
});

test("missingCheckPaths: the test folders and scripts a check needs that do not exist yet", async () => {
  const { missingCheckPaths } = await import(dist("kanban/board.js"));
  const d = mkdtempSync(join(tmpdir(), "chk-"));
  mkdirSync(join(d, "erpnext", "crm"), { recursive: true }); mkdirSync(join(d, "scripts"));
  writeFileSync(join(d, "scripts", "ok.py"), "x");
  assert.deepEqual(missingCheckPaths(d, "pytest legal -q"), ["legal"]);
  assert.deepEqual(missingCheckPaths(d, "pytest erpnext/crm -q"), []);
  assert.deepEqual(missingCheckPaths(d, "python -m pytest branding -k brand -q"), ["branding"]);
  assert.deepEqual(missingCheckPaths(d, "python scripts/ok.py && python scripts/check_x.py"), ["scripts/check_x.py"]);
  assert.deepEqual(missingCheckPaths(d, "npx --no-install tsc --noEmit && npx --no-install eslint ."), []);
  assert.deepEqual(missingCheckPaths(d, "node --test tests/verify/a.test.mjs"), ["tests/verify/a.test.mjs"]);
});

test("card prompt: a card writing its own tests is told where the check looks", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "FSSAI pending", cwd: t.work, test_cmd: "pytest legal -q", writes_tests: true, files: ["erpnext/legal/fssai.json"] });
    const p = K["buildPrompt"](K.get(c.key));
    assert.match(p, /WHERE THE CHECK LOOKS: `pytest legal -q` runs `legal`, which does not exist yet\. Create it exactly there — for example legal\/test_fssai\.py/);
    assert.match(p, /Tests in any other folder \(such as tests\/\) are NOT run/);
  } finally { await t.close(); }
});

test("writesOwnTests: a check folder nobody provides makes the card write its tests (US01516 \"pytest operations\")", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Founder story", cwd: t.work, test_cmd: "pytest operations -q", files: ["docs/operations/founder-story.md"] });
    assert.equal(K.writesOwnTests(K.get(c.key)), true);
    const p = K["buildPrompt"](K.get(c.key));
    assert.match(p, /WHERE THE CHECK LOOKS: `pytest operations -q` runs `operations`/);
    assert.match(p, /This card writes those tests itself/);
    assert.doesNotMatch(p, /The tests are provided/);
    // another open card that will create operations/ provides the tests: then this card does not write them
    story(K, { title: "Ops tests", cwd: t.work, files: ["operations/test_ops.py"] });
    assert.equal(K.writesOwnTests(K.get(c.key)), false);
    // the folder exists: provided tests, as before
    const d = story(K, { title: "Legal", cwd: t.work, test_cmd: "pytest legal -q" });
    mkdirSync(join(t.work, "legal"), { recursive: true });
    assert.equal(K.writesOwnTests(K.get(d.key)), false);
  } finally { await t.close(); }
});

test("writesOwnTests: a card whose text names its missing test file writes it, even with an open tests card on the board (GridSight US0241)", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    story(K, { title: "Run full test suite", cwd: t.work, kind: "tests" });
    const c = story(K, { title: "App shell", cwd: t.work, test_cmd: "node --test tests/ui/shell.test.mjs", body: "Write tests/ui/shell.test.mjs: a real browser test of the shell." });
    assert.equal(K.writesOwnTests(K.get(c.key)), true);
    const d = story(K, { title: "Other", cwd: t.work, test_cmd: "node --test tests/ui/other.test.mjs" });
    assert.equal(K.writesOwnTests(K.get(d.key)), false);   // names nothing: the open tests card may provide it
  } finally { await t.close(); }
});

test("auto-commit: a card whose check passes but whose work is uncommitted gets committed under its key (its files only)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "README.md"), "x\n"); g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "FSSAI pending", cwd: t.work, test_cmd: "test -f legal/test_fssai.py && test -f out.json", files: ["out.json"] });
    mkdirSync(join(t.work, "legal"));
    writeFileSync(join(t.work, "legal", "test_fssai.py"), "x\n");
    writeFileSync(join(t.work, "out.json"), "{ \"fssai_status\": \"pending\", \"display\": \"Pending\" }\n");
    writeFileSync(join(t.work, "stray.txt"), "not this card's\n");
    const q = await K.quickCheck(c.key);
    assert.equal(q.done, true, q.reason);
    const log = g("log", "--format=%s", "-1");
    assert.match(log, new RegExp(`^${c.key}: FSSAI pending`));
    const files = g("show", "--name-only", "--format=", "HEAD").trim().split("\n").sort();
    assert.deepEqual(files, ["legal/test_fssai.py", "out.json"]);           // the stray file is left alone
    assert.match(g("status", "--porcelain"), /\?\? stray\.txt/);
  } finally { await t.close(); }
});

test("a repeated call first switches reading off (the attempt goes on and can write); only a repeat after that stops it", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 4\n");
  try {
    const ls = { tool_calls: [call("terminal", { command: "ls -la src docs" })] };
    t.mock.script([ls, ls, ls, ls, ls, { tool_calls: [call("write_file", { path: "out.ts", content: "export const A = 1;\n" })] }, { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work });
    const r = await t.rt.send(s.id, "build it");
    const msgs = t.rt.db.getMessages(s.id);
    assert.ok(!msgs.some((m) => m.meta?.loop_stopped), "not stopped on the first loop");
    const outs = msgs.filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(outs[4], /^error: reading is switched off/);           // the 5th identical listing is refused
    assert.match(outs[5], /Created out\.ts|out\.ts/);                     // and the model goes on to write
    assert.equal(r.final, "done");
  } finally { await t.close(); }
});

test("reading switched off: the refusal names the card's missing files, and 8 refusals in a row end the attempt", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 1\n");
  try {
    writeFileSync(join(t.work, "a.md"), "x\n");
    const rd = (n) => ({ tool_calls: [call("terminal", { command: `ls -la dir${n}` })] });
    t.mock.script([...Array.from({ length: 14 }, (_, i) => rd(i)), { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { card_files: ["docs/compliance/organic-claims.md", "a.md"] } });
    const r = await t.rt.send(s.id, "build it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    const refusals = outs.filter((o) => /^error: reading is switched off/.test(o));
    assert.match(refusals[0], /This card still needs: docs\/compliance\/organic-claims\.md\. Write docs\/compliance\/organic-claims\.md now/);
    assert.doesNotMatch(refusals[0], /needs: [^.]*a\.md/);                 // files that exist are not listed
    assert.equal(refusals.length, 8);
    assert.match(r.final, /Stopped: the model kept asking to read after reading was switched off \(8 refusals in a row\)/);
  } finally { await t.close(); }
});

test("board memory: lessons from failures are counted across cards and shown within fixed budgets", async () => {
  const { remember, memoryBlock, BUDGET } = await import(dist("kanban/memory.js"));
  let mem = { lessons: [], episodes: [] };
  mem = remember(mem, { key: "US1", title: "One", attempts: 2, files: ["a.ts"], commits: [{ hash: "abc1234def", message: "US1: x" }], comments: [{ by: "system", text: "Work not committed:\n- no commit message starts with US1." }] });
  mem = remember(mem, { key: "US2", title: "Two", attempts: 3, comments: [{ by: "worker", text: "Worker finished (judge: paused — the agent was repeating itself)" }, { by: "system", text: "Work not committed:\n- no commit message starts with US2." }, { by: "agent", text: "command not found: x (an agent's own note is not a failure)" }] });
  const commit = mem.lessons.find((l) => l.id === "commit");
  assert.equal(commit.count, 2); assert.deepEqual(commit.cards, ["US1", "US2"]);
  assert.ok(!mem.lessons.some((l) => l.id === "missing-command"));
  for (let i = 3; i < 30; i++) mem = remember(mem, { key: `US${i}`, title: `Card ${i}`, comments: [] });
  const block = memoryBlock(mem, []);
  assert.match(block, /LESSONS FROM EARLIER CARDS[\s\S]*Commit as soon as the check passes[\s\S]*\[seen on US1, US2\]/);
  assert.equal((block.match(/^- US\d+ /gm) ?? []).length, BUDGET.episodes);   // only the last few finished cards
  assert.match(block, /US29 Card 29/); assert.doesNotMatch(block, /US3 Card 3:/);
});

test("knowledge vault: owner-marked placeholders are found, injected, and a public file that prints one is refused", async () => {
  const { vaultFromSpec, vaultLeaks } = await import(dist("kanban/memory.js"));
  const spec = [
    "- Brand name: Crisp & Crumb Bakes (decided 2026-11-18).",
    "- GSTIN: 37AABCC7381K1Z4 (Andhra Pradesh state code 37; owner says fictional PAN-based format — placeholder)",
    "- FSSAI State/Central Licence No.: 10126003009184 (Category 07 — Bakery Products; placeholder until confirmed)",
    "- Customer support: hello@crispandcrumb.in | +91 891 278 4410"].join("\n");
  const v = vaultFromSpec(spec);
  assert.deepEqual(v.map((x) => x.value), ["37AABCC7381K1Z4", "10126003009184"]);
  const d = mkdtempSync(join(tmpdir(), "vault-"));
  mkdirSync(join(d, "templates", "labels"), { recursive: true }); mkdirSync(join(d, "src"));
  writeFileSync(join(d, "templates", "labels", "fssai.html"), "<p>FSSAI Lic. No. 10126003009184</p>");
  writeFileSync(join(d, "src", "legal.ts"), "export const FSSAI = \"10126003009184\";");   // internal config may keep the value
  assert.deepEqual(vaultLeaks(d, ["templates/labels/fssai.html", "src/legal.ts"], v), [{ file: "templates/labels/fssai.html", name: "FSSAI State/Central Licence No." }]);

  const t = await setup();
  try {
    mkdirSync(join(t.work, "spec")); writeFileSync(join(t.work, "spec", "source.md"), spec);
    mkdirSync(join(t.work, "templates", "labels"), { recursive: true });
    writeFileSync(join(t.work, "templates", "labels", "fssai.html"), "<p>FSSAI Lic. No. 10126003009184</p>\n");
    const K = t.rt.kanban;
    const c = story(K, { title: "Label", cwd: t.work, spec: "spec/source.md", test_cmd: "true", files: ["templates/labels/fssai.html"] });
    const r = await K.runTests(c.key);
    assert.equal(r.code, 1);
    assert.match(r.output, /VAULT — public-facing files print owner-marked placeholder values:\n- templates\/labels\/fssai\.html prints the FSSAI/);
    assert.match(K["buildPrompt"](K.get(c.key)), /KNOWLEDGE VAULT[\s\S]*GSTIN: 37AABCC7381K1Z4[\s\S]*=== YOUR CARD ===/);   // in the shared block, before the card
  } finally { await t.close(); }
});

test("after an edit: write_file and patch report the compiler's errors for that file (tsc, node --check, python, JSON)", async () => {
  const { symlinkSync } = await import("node:fs");
  const t = await setup();
  try {
    mkdirSync(join(t.work, "src")); mkdirSync(join(t.work, "node_modules", ".bin"), { recursive: true });
    symlinkSync(new URL("../node_modules/.bin/tsc", import.meta.url).pathname, join(t.work, "node_modules", ".bin", "tsc"));
    writeFileSync(join(t.work, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022" }, include: ["src"] }));
    t.mock.script([
      { tool_calls: [call("write_file", { path: "src/a.ts", content: "export const N: number = \"text\";\n" })] },
      { tool_calls: [call("patch", { path: "src/a.ts", old_string: "export const N: number = \"text\";", new_string: "export const N: number = 5;" })] },
      { tool_calls: [call("write_file", { path: "b.py", content: "def f(:\n    pass\n" })] },
      { tool_calls: [call("write_file", { path: "c.json", content: "{ \"a\": 1, }\n" })] },
      { tool_calls: [call("write_file", { path: "d.mjs", content: "export const x = 1;\n" })] },
      { content: "done" },
    ]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work });
    await t.rt.send(s.id, "build it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(outs[0], /\[after the edit: tsc reports 1 problem\(s\)[\s\S]*src\/a\.ts:1:14 error TS2322/);
    assert.match(outs[1], /\[after the edit: tsc: no errors in this file\]/);
    assert.match(outs[2], /\[after the edit: py_compile reports/);
    assert.match(outs[3], /\[after the edit: JSON reports 1 problem/);
    assert.match(outs[4], /\[after the edit: node --check: no errors in this file\]/);
    assert.ok(!require_exists(join(t.work, "__pycache__")), "no __pycache__ left in the project");
  } finally { await t.close(); }
});
function require_exists(p) { try { return statSyncFn(p) && true; } catch { return false; } }
import { statSync as statSyncFn } from "node:fs";

test("after an edit: diagnostics can be switched off (agent.diagnostics_after_edit: false)", async () => {
  const t = await setup("agent:\n  diagnostics_after_edit: false\n");
  try {
    t.mock.script([{ tool_calls: [call("write_file", { path: "c.json", content: "{ bad\n" })] }, { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work });
    await t.rt.send(s.id, "x");
    const out = t.rt.db.getMessages(s.id).find((m) => m.role === "tool").content;
    assert.doesNotMatch(out, /after the edit/);
  } finally { await t.close(); }
});

test("card doctor: a .tsx card in a project without React, a missing check command, a missing test folder", async () => {
  const { cardDoctor, failureSignature } = await import(dist("kanban/doctor.js"));
  const d = mkdtempSync(join(tmpdir(), "doc-"));
  writeFileSync(join(d, "package.json"), JSON.stringify({ devDependencies: { typescript: "5", eslint: "9" } }));
  const issues = cardDoctor(d, { files: ["src/components/OrganicBadge.tsx", "docs/a.md"], test_cmd: "pytest catalog -q && markdownlint docs", writes_tests: true },
    { missingPaths: () => ["catalog"], hasCommand: (n) => n === "pytest" });
  assert.match(issues.join("\n"), /OrganicBadge\.tsx, but the project has no UI framework[\s\S]*no JSX/);
  assert.match(issues.join("\n"), /runs `markdownlint`, which is not installed/);
  assert.match(issues.join("\n"), /runs `catalog`, which does not exist yet/);
  writeFileSync(join(d, "package.json"), JSON.stringify({ dependencies: { react: "19" } }));
  assert.doesNotMatch(cardDoctor(d, { files: ["src/A.tsx"] }).join(), /no UI framework/);
  assert.equal(failureSignature("tests failed (exit 5): no tests ran in 0.01s"), failureSignature("tests failed (exit 5): no tests ran in 0.03s"));
});

test("same failure twice in a row blocks the card with the doctor's diagnosis instead of spending the remaining attempts", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n  max_attempts: 5\n");
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Never passes", cwd: t.work, test_cmd: "pytest catalog -q", writes_tests: true });
    K.update(c.key, { attempts: 1 });
    let r = await K.complete(c.key, "worker");
    assert.equal(r.card.status, "ready");
    K.update(c.key, { attempts: 2 });
    r = await K.complete(c.key, "worker");
    assert.equal(r.card.status, "blocked");
    assert.match(K.get(c.key).comments.map((x) => x.text).join("\n"), /Blocked: 2 attempts in a row failed the same way[\s\S]*Card doctor:/);
  } finally { await t.close(); }
});

test("regression gate: a card whose own check passes but breaks a finished card's check is not done", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    writeFileSync(join(t.work, "a.txt"), "x\n");
    const a = story(K, { title: "Earlier", cwd: t.work, test_cmd: "test -f a.txt" });
    assert.equal((await K.complete(a.key)).card.status, "done");
    const b = story(K, { title: "Later", cwd: t.work, test_cmd: "rm -f a.txt && true" });
    const r = await K.complete(b.key);
    assert.equal(r.passed, false);
    assert.match(r.detail, new RegExp(`breaks the check of ${a.key}`));
  } finally { await t.close(); }
});

test("stall watchdog: when the card's check gives the same result for stall_minutes the attempt ends", async () => {
  const t = await setup();
  try {
    const { progressProbes } = await import(dist("loop/autonomy.js"));
    const step = { tool_calls: [call("terminal", { command: "sleep 0.3" })] };
    t.mock.script([step, step, step, step, step, step, { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { stall_minutes: 0.01 } });   // 0.6 s
    progressProbes.set(s.id, async () => "tests failed (exit 5): no tests ran");
    const r = await t.rt.send(s.id, "work");
    progressProbes.delete(s.id);
    assert.match(r.final, /Stopped: no progress — the card's check has given the same result for/);
  } finally { await t.close(); }
});

test("card doctor: `npm test` with npm init's placeholder script (or none) is flagged with a working fix", async () => {
  const { cardDoctor } = await import(dist("kanban/doctor.js"));
  const d = mkdtempSync(join(tmpdir(), "npmt-"));
  writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { test: "echo \"Error: no test specified\" && exit 1" } }));
  const a = cardDoctor(d, { test_cmd: "npm test -- cookieNames" }).join("\n");
  assert.match(a, /only npm init's placeholder "test" script, which always fails[\s\S]*"test": "node --test --test-name-pattern"/);
  writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { lint: "eslint ." }, devDependencies: { vitest: "3" } }));
  assert.match(cardDoctor(d, { test_cmd: "npm run test:unit" }).join("\n"), /no "test:unit" script[\s\S]*"test:unit": "vitest run"/);
  writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  assert.doesNotMatch(cardDoctor(d, { test_cmd: "npm test" }).join("\n"), /script/);
});

test("a scratch write does not reset the no-writing counter; a write to a card file does", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 1\n");
  try {
    const rd = (n) => ({ tool_calls: [call("terminal", { command: `ls -la d${n}` })] });
    const scratch = { tool_calls: [call("write_file", { path: "src/data/cookies.json.tmp_check", content: "{\"ok\": 1}\n" })] };
    t.mock.script([rd(1), rd(2), rd(3), scratch, rd(4), { tool_calls: [call("write_file", { path: "src/lib/cookieNames.ts", content: "export const OLD_NAMES = [\"badam\"];\n" })] }, rd(5), { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { card_files: ["src/lib/cookieNames.ts", "src/data/cookies.json"] } });
    await t.rt.send(s.id, "build it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(outs[4], /^error: reading is switched off/, "still switched off after the scratch write");
    assert.doesNotMatch(outs[6], /^error: reading is switched off/, "back on after a write to a card file");
  } finally { await t.close(); }
});

test("recover: re-queuing an interrupted card also clears its commit-key lock (a killed worker never cleaned it up)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    execFileSync("git", ["init", "-q"], { cwd: t.work });
    const K = t.rt.kanban;
    const c = story(K, { title: "Was running", cwd: t.work });
    K.update(c.key, { status: "running", attempts: 1 });
    writeFileSync(join(t.work, ".git", "stitap-card"), c.key);
    const other = join(t.work, ".git", "stitap-card");
    K.recover();
    assert.equal(K.get(c.key).status, "ready");
    assert.equal(require_exists(other), false, "the stale lock is gone");
  } finally { await t.close(); }
});

test("a failing npm-script check shows what npm really ran (the doubled argument is visible)", async () => {
  const { expandNpmCheck } = await import(dist("kanban/doctor.js"));
  const d = mkdtempSync(join(tmpdir(), "npmx-"));
  writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { test: "node --test --test-name-pattern cookieNames" } }));
  assert.equal(expandNpmCheck(d, "npm test -- cookieNames"), "node --test --test-name-pattern cookieNames cookieNames");
  assert.equal(expandNpmCheck(d, "npm run lint"), "npm lint: no such script in package.json");
  assert.equal(expandNpmCheck(d, "pytest legal -q"), undefined);
  const t = await setup();
  try {
    writeFileSync(join(t.work, "package.json"), JSON.stringify({ scripts: { test: "exit 3" } }));
    const K = t.rt.kanban;
    const c = story(K, { title: "npm check", cwd: t.work, test_cmd: "npm test -- names" });
    const r = await K.runTests(c.key);
    assert.notEqual(r.code, 0);
    assert.match(r.output, /The check ran: `exit 3 names`/);
  } finally { await t.close(); }
});

test("kanban set (CLI): re-plan a card's status, check, files and dependencies, with the reason on the card", async () => {
  const { execFileSync } = await import("node:child_process");
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const a = story(K, { title: "Dropped dup", cwd: t.work });
    const b = story(K, { title: "Keeps", cwd: t.work, depends_on: [a.id] });
    await t.close();
    const cli = (args) => execFileSync(process.execPath, [new URL("../bin/harness.mjs", import.meta.url).pathname, ...args], { env: { ...process.env, STITAP_HOME: t.home }, encoding: "utf8", cwd: t.work });
    cli(["kanban", "set", a.key, "status=backlog", "note=dropped: duplicate"]);
    cli(["kanban", "set", b.key, "test_cmd=pytest fleet -q", "depends=", "writes_tests=true"]);
    const { Runtime } = await import(dist("index.js"));
    const rt2 = await Runtime.create({ home: t.home, cwd: t.work });
    const K2 = rt2.kanban;
    assert.equal(K2.get(a.key).status, "backlog");
    assert.match(K2.get(a.key).comments.at(-1).text, /Re-plan: status → backlog\. dropped: duplicate/);
    assert.equal(K2.get(b.key).test_cmd, "pytest fleet -q");
    assert.deepEqual(K2.get(b.key).depends_on, []);
    await rt2.shutdown();
  } catch (e) { await t.close().catch(() => {}); throw e; }
});

test("the watchdog finishes the attempt as soon as the card's check passes and the work is committed", async () => {
  const t = await setup();
  try {
    const { progressProbes } = await import(dist("loop/autonomy.js"));
    let calls = 0;
    const w = (n) => ({ tool_calls: [call("write_file", { path: `f${n}.ts`, content: `export const A${n} = ${n};\n` })] });
    t.mock.script([w(1), w(2), w(3), w(4), { content: "still going" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { stall_minutes: 45 } });
    progressProbes.set(s.id, async () => (++calls >= 2 ? "DONE" : "tests failed (exit 1)"));
    const r = await t.rt.send(s.id, "work");
    progressProbes.delete(s.id);
    assert.match(r.final, /^Done: the card's check passes and the work is committed/);
    assert.equal(t.mock.requests.length, 2, "stopped right after the step that made the check pass");
  } finally { await t.close(); }
});

test("auto-commit also commits the new helper files the card's files import", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "README.md"), "x\n"); g("add", "-A"); g("commit", "-qm", "init");
    mkdirSync(join(t.work, "src", "components"), { recursive: true }); mkdirSync(join(t.work, "src", "lib"));
    writeFileSync(join(t.work, "src", "components", "Daily.tsx"), "export { daily } from \"../lib/daily.ts\";\n");
    writeFileSync(join(t.work, "src", "lib", "daily.ts"), "import { n } from \"./util.ts\";\nexport const daily = () => n * 600;\n");
    writeFileSync(join(t.work, "src", "lib", "util.ts"), "export const n = 1;\n");
    writeFileSync(join(t.work, "src", "lib", "unrelated.ts"), "export const u = 2;\n");
    const K = t.rt.kanban;
    const c = story(K, { title: "Daily", cwd: t.work, test_cmd: "test -f src/components/Daily.tsx", files: ["src/components/Daily.tsx"] });
    assert.equal((await K.quickCheck(c.key)).done, true);
    const files = g("show", "--name-only", "--format=", "HEAD").trim().split("\n").sort();
    assert.deepEqual(files, ["src/components/Daily.tsx", "src/lib/daily.ts", "src/lib/util.ts"]);
  } finally { await t.close(); }
});

test("outsidePathHint: a check looking one folder too high for a file the project has (US01517)", async () => {
  const { outsidePathHint } = await import(dist("kanban/doctor.js"));
  const d = mkdtempSync(join(tmpdir(), "proj-"));
  mkdirSync(join(d, "erpnext", "support"), { recursive: true }); writeFileSync(join(d, "erpnext", "support", "tickets.json"), "{}");
  const up = join(d, "..");
  const out = `E       AssertionError: missing support tickets file: ${up}/erpnext/support/tickets.json\nsupport/test_tickets.py:13: AssertionError`;
  const h = outsidePathHint(d, out);
  assert.match(h, /WRONG FOLDER/);
  assert.ok(h.includes(join(d, "erpnext/support/tickets.json")));
  assert.equal(outsidePathHint(d, `E  missing: ${up}/nothing/here.json`), undefined);
  assert.equal(outsidePathHint(d, `E  fails in ${d}/erpnext/support/tickets.json`), undefined);
});

test("complete: uncommitted work with a failing check reports the test failure, not 'not committed' (US01517)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "README.md"), "x\n"); g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "Support", cwd: t.work, test_cmd: "echo '3 failed in 0.02s'; exit 1", files: ["out.json"] });
    writeFileSync(join(t.work, "out.json"), JSON.stringify({ support_email: "hello@example.in", support_phone: "+91 90000 00000", queue: "support" }, null, 2) + "\n");
    const r = await K.complete(c.key, "worker");
    assert.equal(r.passed, false);
    assert.match(r.detail, /^tests failed \(exit 1\): 3 failed/);
    const card = K.get(c.key);
    assert.match(card.last_failure, /^tests failed/);
    assert.ok(card.comments.some((m) => /Tests failed[\s\S]*Also not committed yet/.test(m.text ?? m.body)));
  } finally { await t.close(); }
});

test("hollowCheck: a name filter no test matches runs nothing and is hollow (US01518 `npm test -- checkout`)", async () => {
  const { hollowCheck, namePattern } = await import(dist("kanban/hollow.js"));
  const d = mkdtempSync(join(tmpdir(), "names-"));
  writeFileSync(join(d, "package.json"), JSON.stringify({ scripts: { test: "node --test --test-name-pattern" } }));
  mkdirSync(join(d, "tests"));
  writeFileSync(join(d, "tests", "a.test.ts"), 'import { test } from "node:test";\ntest("cookieNames: old names are replaced", () => {});\n');
  assert.equal(namePattern(d, "npm test -- checkout"), "checkout");
  assert.equal(namePattern(d, "node --test --test-name-pattern=cart tests"), "cart");
  assert.equal(namePattern(d, "pytest support -q"), undefined);
  assert.match(hollowCheck(d, "npm test -- checkout").join("\n"), /no test in the project has "checkout" in its name/);
  assert.deepEqual(hollowCheck(d, "npm test -- cookieNames"), []);
  writeFileSync(join(d, "tests", "checkout.test.ts"), 'import { test } from "node:test";\ntest(`checkout: free above 599`, () => {});\n');
  assert.deepEqual(hollowCheck(d, "npm test -- checkout"), []);
});

test("quickCheck: a card retried for breaking earlier cards is not done while they still break (US01518)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "README.md"), "x\n"); g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const old = story(K, { title: "Base", cwd: t.work, test_cmd: "test ! -f broken.flag" });
    K.update(old.id, { status: "done", test_result: { at: Date.now(), cmd: "test ! -f broken.flag", code: 0, output: "" } });
    const c = story(K, { title: "Shipping", cwd: t.work, test_cmd: "true" });
    writeFileSync(join(t.work, "broken.flag"), "x\n"); g("add", "-A"); g("commit", "-qm", `${c.key}: shipping`);
    K.update(c.id, { last_failure: `breaks the check of ${old.key}` });
    const q = await K.quickCheck(c.key);
    assert.equal(q.done, false);
    assert.match(q.reason, new RegExp(`^earlier cards still break[\\s\\S]*${old.key}`));
    g("rm", "-q", "broken.flag"); g("commit", "-qm", `${c.key}: fix`);
    assert.equal((await K.quickCheck(c.key)).done, true);
  } finally { await t.close(); }
});

test("quickCheck: a card whose own check passes is not done while its files do not compile (US01523)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "README.md"), "x\n"); g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "Pickup", cwd: t.work, test_cmd: "true", files: ["fleet/pickup.py"] });
    mkdirSync(join(t.work, "fleet"));
    writeFileSync(join(t.work, "fleet", "pickup.py"), "def slots(day):\n    return [d for d in day if d.open\n");
    g("add", "-A"); g("commit", "-qm", `${c.key}: pickup`);
    const q = await K.quickCheck(c.key);
    assert.equal(q.done, false);
    assert.match(q.reason, /^the definition of done needs the card's files to compile[\s\S]*fleet\/pickup\.py/);
    writeFileSync(join(t.work, "fleet", "pickup.py"), "def slots(day):\n    return [d for d in day if d.open]\n");
    g("add", "-A"); g("commit", "-qm", `${c.key}: fix`);
    assert.equal((await K.quickCheck(c.key)).done, true);
  } finally { await t.close(); }
});

test("compileErrors: tsc's '.js' hint becomes '.ts' in a project that imports .ts files directly", async () => {
  const { compileErrors } = await import(dist("tools/afteredit.js"));
  const { symlinkSync } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "tsx-"));
  symlinkSync(new URL("../node_modules", import.meta.url).pathname, join(d, "node_modules"));
  writeFileSync(join(d, "package.json"), JSON.stringify({ type: "module" }));
  writeFileSync(join(d, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, module: "NodeNext", moduleResolution: "NodeNext", noEmit: true, allowImportingTsExtensions: true }, include: ["src"] }));
  mkdirSync(join(d, "src"));
  writeFileSync(join(d, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(d, "src", "b.ts"), 'import { a } from "./a";\nexport const b = a + 1;\n');
  const errs = await compileErrors(["src/b.ts", "src/a.ts"], d);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^src\/b\.ts:1:\d+ error TS2835[\s\S]*Use '\.\/a\.ts': this project imports \.ts files directly/);
  writeFileSync(join(d, "src", "b.ts"), 'import { a } from "./a.ts";\nexport const b = a + 1;\n');
  assert.deepEqual(await compileErrors(["src/b.ts"], d), []);
});

test("runTests: a writes-tests card whose name filter only matches another card's tests is hollow (US01523 `npm test -- fleet`)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "package.json"), JSON.stringify({ type: "module", scripts: { test: "node --test --test-name-pattern" } }));
    mkdirSync(join(t.work, "tests"));
    writeFileSync(join(t.work, "tests", "evFleet.test.mjs"), 'import { test } from "node:test";\ntest("evFleet: the EV fleet plans a route", () => {});\n');
    g("add", "-A"); g("commit", "-qm", "US01524: ev fleet");
    const K = t.rt.kanban;
    const c = story(K, { title: "Pickups", cwd: t.work, test_cmd: "npm test -- fleet", writes_tests: true });
    const r1 = await K.runTests(c.key);
    assert.equal(r1.code, 1);
    assert.match(r1.output, /only tests it runs belong to other cards \(tests\/evFleet\.test\.mjs\)/);
    writeFileSync(join(t.work, "tests", "fleetPickup.test.mjs"), 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fleet pickup: is scheduled", () => { assert.equal(JSON.parse("{\\"s\\":1}").s, 1); });\n');
    const r2 = await K.runTests(c.key);
    assert.equal(r2.code, 0, r2.output);
  } finally { await t.close(); }
});

test("write-only by the clock: a card session that writes none of its files for write_only_after_minutes stops reading (US01526)", async () => {
  // 0.00001 min ≈ 0.6 ms; the step count alone (write_nudge_after 6 → 18 steps) would never switch reading off in 4 steps
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 6\n  write_only_after_minutes: 0.00001\n");
  try {
    const rd = (n) => ({ tool_calls: [call("terminal", { command: `ls -la dir${n}` })] });
    t.mock.script([rd(1), rd(2), rd(3), rd(4), { content: "done" }]);
    const s = t.rt.createSession({ source: "kanban", cwd: t.work, meta: { card_files: ["src/modules/maps.ts"] } });
    await t.rt.send(s.id, "build it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.ok(outs.some((o) => /minutes without writing any of this card's files\. Reading is switched off now/.test(o)), outs.join("\n---\n"));
    assert.match(outs.at(-1), /^error: reading is switched off[\s\S]*src\/modules\/maps\.ts/);
  } finally { await t.close(); }
});

test("write-only by the clock: off for sessions without card files and when set to 0", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 6\n  write_only_after_minutes: 0.00001\n");
  try {
    const rd = (n) => ({ tool_calls: [call("terminal", { command: `ls -la dir${n}` })] });
    t.mock.script([rd(1), rd(2), rd(3), { content: "done" }]);
    const s = t.rt.createSession({ source: "cli", cwd: t.work });
    await t.rt.send(s.id, "look around");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content).join("\n");
    assert.doesNotMatch(outs, /Reading is switched off|reading is switched off/);
  } finally { await t.close(); }
});

test("commit gate: a writes-tests card's own test file must be committed, and auto-commit includes it (US01526)", async () => {
  const t = await setup();
  try {
    const { execFileSync } = await import("node:child_process");
    const g = (...a) => execFileSync("git", a, { cwd: t.work, encoding: "utf8" });
    g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    writeFileSync(join(t.work, "package.json"), JSON.stringify({ type: "module", scripts: { test: "node --test --test-name-pattern" } }));
    g("add", "-A"); g("commit", "-qm", "init");
    const K = t.rt.kanban;
    const c = story(K, { title: "Maps", cwd: t.work, test_cmd: "npm test -- maps", writes_tests: true, files: ["src/maps.mjs"] });
    mkdirSync(join(t.work, "src")); mkdirSync(join(t.work, "tests"));
    writeFileSync(join(t.work, "src", "maps.mjs"), 'export const provider = { name: "OpenStreetMap", google: false };\n');
    writeFileSync(join(t.work, "tests", "maps.test.mjs"), 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { provider } from "../src/maps.mjs";\ntest("maps: the provider is OpenStreetMap", () => { assert.equal(provider.name, "OpenStreetMap"); });\n');
    g("add", "src/maps.mjs"); g("commit", "-qm", `${c.key}: maps module`);    // the worker commits the module, not its test
    const u = await K["uncommitted"](K.get(c.key));
    assert.match(u, /not committed \(new or modified\): tests\/maps\.test\.mjs/);
    assert.equal(await K["autoCommit"](K.get(c.key)), true);
    assert.match(g("show", "--name-only", "--format=", "HEAD"), /tests\/maps\.test\.mjs/);
    assert.equal(await K["uncommitted"](K.get(c.key)), null);
  } finally { await t.close(); }
});

test("card doctor: a binary data file in a card's files (a map extract) is flagged as something to download, not write (US0183)", async () => {
  const { cardDoctor, isDownloadedData } = await import(dist("kanban/doctor.js"));
  assert.equal(isDownloadedData("data/maps/ap-telangana.osm.pbf"), true);
  assert.equal(isDownloadedData("models/flint.gguf"), true);
  assert.equal(isDownloadedData("config/vroom/config.yml"), false);
  assert.equal(isDownloadedData("src/routes.ts"), false);
  const d = cardDoctor(mkdtempSync(join(tmpdir(), "doc-")), { files: ["docker-compose.vroom-osrm.yml", "data/maps/ap-telangana.osm.pbf"] });
  assert.match(d.join("\n"), /data\/maps\/ap-telangana\.osm\.pbf is a binary data file that you cannot write[\s\S]*Write the setup script that fetches it[\s\S]*owner's approval/);
});

test("images: parse refs, find them in compose files and Dockerfiles, and ask the registry (fake answers)", async () => {
  const m = await import(dist("kanban/images.js"));
  m.clearImageCache();
  assert.deepEqual(m.parseImage("postgres:16"), { ref: "postgres:16", registry: "docker.io", repo: "library/postgres", tag: "16" });
  assert.deepEqual(m.parseImage("ghcr.io/Project-OSRM/osrm-backend:v26.11.0-debian"), { ref: "ghcr.io/Project-OSRM/osrm-backend:v26.11.0-debian", registry: "ghcr.io", repo: "project-osrm/osrm-backend", tag: "v26.11.0-debian" });
  assert.equal(m.parseImage("traccar/traccar").tag, "latest");
  assert.equal(m.parseImage("${IMAGE}:1"), undefined);
  assert.equal(m.parseImage("localhost:5000/app:1"), undefined);
  assert.deepEqual(m.imagesIn("services:\n  a:\n    image: kartoza/vroom:0.24.0\n  b:\n    image: \"postgres:16\"\n", "docker-compose.yml"), ["kartoza/vroom:0.24.0", "\"postgres:16\""]);
  assert.deepEqual(m.imagesIn("FROM --platform=linux/amd64 node:22 AS build\nFROM scratch\n", "Dockerfile"), ["node:22"]);
  const fake = async (url, init = {}) => {
    if (url.includes("hub.docker.com")) return { ok: !url.includes("kartoza"), status: url.includes("kartoza") ? 404 : 200, json: async () => ({}) };
    if (url.includes("/token")) return url.includes("osrm/osrm-backend") && !url.includes("project-osrm") ? { ok: false, status: 403, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ token: "t" }) };
    return { ok: !url.includes("v9.9.9"), status: url.includes("v9.9.9") ? 404 : 200, json: async () => ({}) };
  };
  assert.equal(await m.imageStatus(m.parseImage("kartoza/vroom:0.24.0"), fake), "missing");
  assert.equal(await m.imageStatus(m.parseImage("postgres:16"), fake), "found");
  assert.equal(await m.imageStatus(m.parseImage("ghcr.io/osrm/osrm-backend:5.27.0"), fake), "missing", "ghcr 403 on the token: missing or private");
  assert.equal(await m.imageStatus(m.parseImage("ghcr.io/project-osrm/osrm-backend:v9.9.9"), fake), "missing");
  assert.equal(await m.imageStatus(m.parseImage("ghcr.io/project-osrm/osrm-backend:v26.11.0-debian"), fake), "found");
  assert.equal(await m.imageStatus(m.parseImage("quay.io/x/y:1"), async () => { throw new Error("offline"); }), "unknown", "no network never fails a card");
});

test("runTests: a passing check fails when the card pins a container image that does not exist (US0154/US0183)", async () => {
  const t = await setup();
  try {
    const { clearImageCache } = await import(dist("kanban/images.js"));
    clearImageCache();
    const K = t.rt.kanban;
    K.imageFetch = async (url) => ({ ok: !url.includes("kartoza"), status: url.includes("kartoza") ? 404 : 200, json: async () => ({}) });
    writeFileSync(join(t.work, "docker-compose.vroom.yml"), "services:\n  vroom:\n    image: kartoza/vroom:0.24.0\n  db:\n    image: postgres:16\n");
    const c = story(K, { title: "Routing", cwd: t.work, test_cmd: "grep -q kartoza/vroom:0.24.0 docker-compose.vroom.yml", files: ["docker-compose.vroom.yml"] });
    const r = await K.runTests(c.key);
    assert.equal(r.code, 1);
    assert.match(r.output, /IMAGE NOT FOUND[\s\S]*- kartoza\/vroom:0\.24\.0 \(in docker-compose\.vroom\.yml; docker\.io says missing\)/);
    assert.doesNotMatch(r.output, /postgres:16 \(in/);
    writeFileSync(join(t.work, "docker-compose.vroom.yml"), "services:\n  vroom:\n    image: ghcr.io/vroom-project/vroom-docker:v1.15.0\n");
    K.imageFetch = async () => ({ ok: true, status: 200, json: async () => ({ token: "t" }) });
    const c2 = story(K, { title: "Routing 2", cwd: t.work, test_cmd: "true", files: ["docker-compose.vroom.yml"] });
    assert.equal((await K.runTests(c2.key)).code, 0);
  } finally { await t.close(); }
});

test("runTests: a check whose test folder is missing says where to write the tests in the failure itself (US0185)", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Geofences", cwd: t.work, test_cmd: "pytest fleet/geofences -q", writes_tests: true, files: ["config/geofences.json"] });
    const r = await K.runTests(c.key);
    assert.notEqual(r.code, 0);
    assert.match(r.output, /MISSING TEST FILES: `pytest fleet\/geofences -q` runs `fleet\/geofences`, which does not exist\. Write the card's tests there now with write_file \(for example fleet\/geofences\/test_card\.py\)/);
  } finally { await t.close(); }
});

test("hollowCheck: a test that writes the crate it tests, and assert!(true)-only cargo tests, are hollow", async () => {
  const { hollowCheck } = await import(dist("kanban/hollow.js"));
  const d = mkdtempSync(join(tmpdir(), "hollow-gen-"));
  mkdirSync(join(d, "tests")); mkdirSync(join(d, "k", "src"), { recursive: true }); mkdirSync(join(d, "k", "tests"));
  writeFileSync(join(d, "tests", "c2.test.mjs"), `import { writeFileSync, readFileSync, existsSync } from "fs";\nif (!existsSync("k/Cargo.toml")) writeFileSync("k/Cargo.toml", "[package]");\nwriteFileSync("k/src/lib.rs", "// x");\nconsole.log(readFileSync("k/Cargo.toml","utf8"));\n`);
  writeFileSync(join(d, "k", "Cargo.toml"), "[package]\nname=\"k\"\n");
  writeFileSync(join(d, "k", "src", "lib.rs"), "// x\n");
  writeFileSync(join(d, "k", "tests", "t.rs"), "#[test]\nfn t() {\n    assert!(true);\n}\n");
  const r = hollowCheck(d, "cargo test --manifest-path k/Cargo.toml && node --test tests/c2.test.mjs");
  assert.ok(r.some((x) => /writes project files itself/.test(x)), r.join("\n"));
  assert.ok(r.some((x) => /assert!\(true\)/.test(x)), r.join("\n"));
  // a real crate test and a test writing only a report in a temp dir are fine
  writeFileSync(join(d, "k", "tests", "t.rs"), "#[test]\nfn t() {\n    assert_eq!(k::add(1, 2), 3);\n}\n");
  writeFileSync(join(d, "tests", "c2.test.mjs"), `import { mkdtempSync, writeFileSync } from "fs";\nimport { tmpdir } from "os";\nconst t = mkdtempSync(tmpdir() + "/x");\nwriteFileSync(t + "/r.json", "{}");\n`);
  assert.deepEqual(hollowCheck(d, "cargo test --manifest-path k/Cargo.toml && node --test tests/c2.test.mjs"), []);
});

test("hollowCheck: a JS test whose only assertion checks that a value exists is a placeholder; a real one is not", async () => {
  const { placeholderTestsJs, hollowCheck } = await import(dist("kanban/hollow.js"));
  const fake = `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
    `test('journey', { timeout: 5000 }, async () => {\n  // TODO_OWNER: drive the journey; placeholder until the API is confirmed.\n  const srv = await start();\n  assert.ok(srv, 'server started');\n});\n`;
  const real = `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
    `test('bill', async () => {\n  const gstin = 'TODO_OWNER';   // config placeholder, not a fake test\n  assert.equal(total(2, 100), 236);\n  assert.ok(gstin);\n});\n`;
  assert.equal(placeholderTestsJs(fake).length, 1);
  assert.match(placeholderTestsJs(fake)[0], /checks a result/);
  assert.deepEqual(placeholderTestsJs(real), []);
  const d = mkdtempSync(join(tmpdir(), "hollow-js-"));
  mkdirSync(join(d, "tests"));
  writeFileSync(join(d, "tests", "a.test.mjs"), fake);
  assert.ok(hollowCheck(d, "node --test tests/a.test.mjs").some((r) => /a\.test\.mjs/.test(r)), "the done check refuses the placeholder");
  writeFileSync(join(d, "tests", "a.test.mjs"), real);
  assert.deepEqual(hollowCheck(d, "node --test tests/a.test.mjs"), []);
});

test("stubRoutes: fixed-answer routes are found; routes that read the request or call a module are not", async () => {
  const { stubRoutes } = await import(dist("kanban/hollow.js"));
  const src = [
    "add('GET', '/api/me', () => ({ ok: true, role: 'cashier' }));",
    "add('POST', '/api/stock/wastage', () => ({ ok: true }));",
    "add('GET', '/api/kitchen/stations', () => ({ ok: true, stations: [] }));",
    "add('GET', '/api/stock', 'stock.read', async (_req, res) => { json(res, 200, { stock: loadStock() }); });",
    "add('GET', '/api/menu', () => ({ items: loadMenu() }));",
    "app.get('/health', () => ({ ok: true, uptime }));",
  ].join("\n");
  assert.deepEqual(stubRoutes(src), ["GET /api/me", "POST /api/stock/wastage", "GET /api/kitchen/stations"]);
});

test("terminal: test runs are recognised (and get the board's test time limit); other commands are not", async () => {
  const { TEST_RUN } = await import(dist("tools/terminal.js"));
  for (const c of ["node --test tests/a.test.mjs", "cd /x && node --test --test-timeout=20000 tests/T00.test.mjs 2>&1 | tail -20", "npm test", "npm run test", "npx vitest run", "pytest -q", "go test ./..."])
    assert.ok(TEST_RUN.test(c), c);
  for (const c of ["node server.mjs", "npm install", "ls tests", "cat tests/a.test.mjs", "git commit -m 'test fix'"])
    assert.ok(!TEST_RUN.test(c), c);
});

