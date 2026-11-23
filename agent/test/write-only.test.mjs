// The write-nudge escalates: after three ignored nudges the model gets only the writing tools until it writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setup, call, dist } from "./helpers.mjs";

const toolNames = (req) => (req.tools ?? []).map((t) => t.function?.name ?? t.name);

test("write-nudge escalation: reading is switched off after 3 nudges and back on after a write", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 1\n");
  try {
    for (const f of ["a.md", "b.md", "c.md", "d.md"]) writeFileSync(join(t.work, f), "x\n");
    t.mock.script([
      { tool_calls: [call("read_file", { path: "a.md" })] },
      { tool_calls: [call("read_file", { path: "b.md" })] },
      { tool_calls: [call("read_file", { path: "c.md" })] },     // 3rd step without writing: reading goes off
      { tool_calls: [call("read_file", { path: "d.md" })] },     // refused
      { tool_calls: [call("write_file", { path: "out.ts", content: "export const A = 1;\n" })] },
      { tool_calls: [call("read_file", { path: "a.md" })] },     // allowed again
      { content: "done" },
    ]);
    const s = t.rt.createSession({ source: "cli", cwd: t.work });
    await t.rt.send(s.id, "build it");
    const reqs = t.mock.requests;
    assert.ok(toolNames(reqs[0]).includes("read_file"));
    for (const i of [3, 4]) {
      const names = toolNames(reqs[i]);
      assert.ok(names.includes("write_file"), `request ${i} offers write_file`);
      assert.deepEqual(names, toolNames(reqs[0]), `request ${i} keeps the same tool list (the prompt cache survives)`);
    }
    assert.ok(toolNames(reqs[5]).includes("read_file"), "reading is back after the write");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    assert.match(outs[2], /Reading is switched off now/);
    assert.match(outs[3], /^error: reading is switched off/);
    assert.doesNotMatch(outs[5], /^error/);
  } finally { await t.close(); }
});

test("searchedFiles: grep/cat/sed targets count, patterns and scripts do not, cd is followed", async () => {
  const { searchedFiles } = await import(dist("loop/agent.js"));
  const { mkdtempSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const d = mkdtempSync(join(tmpdir(), "sf-"));
  mkdirSync(join(d, "spec"));
  writeFileSync(join(d, "spec", "source.md"), "x\n"); writeFileSync(join(d, "check.py"), "x\n"); writeFileSync(join(d, "brand"), "x\n");
  const t = (command) => searchedFiles({ name: "terminal", arguments: JSON.stringify({ command }) }, d).searched.map((p) => p.slice(d.length + 1));
  assert.deepEqual(t(`grep -n -i -E "brand|legal" spec/source.md | head -20`), ["spec/source.md"]);
  assert.deepEqual(t(`cd ${d}/spec && sed -n '1,60p' source.md; echo ===`), ["spec/source.md"]);
  assert.deepEqual(t(`python3 check.py; echo EXIT=$?`), []);            // running a script is not a search
  assert.deepEqual(t(`grep -rn "brand" .`), []);                         // the pattern "brand" is not the file brand
  const w = searchedFiles({ name: "write_file", arguments: JSON.stringify({ path: "spec/source.md", content: "y" }) }, d);
  assert.deepEqual(w.written, [join(d, "spec", "source.md")]);
});

test("repeated searches of one file: a note at the 4th, reading off at the 6th, even with writes in between", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 6\n");
  try {
    writeFileSync(join(t.work, "spec.md"), "brand: X\n");
    const grep = (p) => ({ tool_calls: [call("terminal", { command: `grep -n "${p}" spec.md` })] });
    const write = (n) => ({ tool_calls: [call("write_file", { path: `o${n}.ts`, content: "export {};\n" })] });
    t.mock.script([grep("a"), grep("b"), write(1), grep("c"), grep("d"), write(2), grep("e"), grep("f"), grep("g"), { content: "done" }]);
    const s = t.rt.createSession({ source: "cli", cwd: t.work });
    await t.rt.send(s.id, "build it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content);
    // tool outputs: g1 g2 w1 g3 g4 w2 g5 g6 g7
    assert.doesNotMatch(outs[3], /searched or read/);
    assert.match(outs[4], /searched or read spec\.md \(4 times\)/);
    assert.match(outs[7], /searched the same file 6 or more times\. Reading is switched off/);
    assert.match(outs[8], /^error: reading is switched off/);
    const names = (req) => (req.tools ?? []).map((x) => x.function?.name ?? x.name);
    assert.deepEqual(names(t.mock.requests[8]), names(t.mock.requests[0]), "the tool list never changes (reading is refused instead)");
  } finally { await t.close(); }
});

test("paging forward through a file with read_file plus a grep per step is not a repeated search", async () => {
  const t = await setup("agent:\n  tool_profile: slm\n  write_nudge_after: 6\n");
  try {
    writeFileSync(join(t.work, "spec.md"), Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n"));
    const step = (off, p) => ({ tool_calls: [call("read_file", { path: "spec.md", offset: off, limit: 50 }), call("terminal", { command: `grep -n "${p}" spec.md` }), call("terminal", { command: `grep -c "${p}" spec.md` })] });
    t.mock.script([step(1, "a"), step(51, "b"), step(101, "c"), { content: "done" }]);
    const s = t.rt.createSession({ source: "cli", cwd: t.work });
    await t.rt.send(s.id, "read it");
    const outs = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool").map((m) => m.content).join("\n");
    assert.doesNotMatch(outs, /searched or read|searched the same file/);   // 3 new pages, 3 grep steps (two greps in one step count once)
  } finally { await t.close(); }
});

test("card prompt: no 'export names exactly' hunt, and missing owner inputs become a comment", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/kanban/board.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /follow its file names, export names and structure exactly/);
  assert.match(src, /A value you cannot find in one search is missing/);
});
