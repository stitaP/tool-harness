// Guards from watching the DineFlow swarm (2026-12-06): fake media files, and comments that reach a running worker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup, call, dist } from "./helpers.mjs";

// DineFlow US0462 (2026-12-05): the read guard told the model to "write …mp4 now with write_file" and it wrote a 382-byte
// text file as the video; the board then counted the file as built.
test("media outputs: a text file posing as an mp4 is not built, and write_file refuses media paths", async () => {
  const { isTextFile, fakeMediaReason, GENERATED_MEDIA } = await import(dist("util/media.js"));
  const { stubFiles } = await import(dist("kanban/verify.js"));
  const d = mkdtempSync(join(tmpdir(), "media-"));
  writeFileSync(join(d, "fake.mp4"), "This file is produced by running the recorder. Placeholder until then.\n");
  writeFileSync(join(d, "real.mp4"), Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]));
  assert.ok(GENERATED_MEDIA.test("out/vertical/t01.mp4") && GENERATED_MEDIA.test("a.PNG") && !GENERATED_MEDIA.test("a.svg"));
  assert.equal(isTextFile(join(d, "fake.mp4")), true);
  assert.equal(isTextFile(join(d, "real.mp4")), false);
  assert.match(fakeMediaReason("fake.mp4", join(d, "fake.mp4")), /text file \(\d+ bytes\), not a real mp4/);
  assert.equal(fakeMediaReason("real.mp4", join(d, "real.mp4")), "");
  const bad = stubFiles(d, ["fake.mp4", "real.mp4"]);
  assert.equal(bad.length, 1);
  assert.match(bad[0], /^fake\.mp4 is a text file/);

  const t = await setup();
  try {
    t.mock.script([{ tool_calls: [call("write_file", { path: "out/video.mp4", content: "placeholder" })] }, { content: "ok" }]);
    const s = t.rt.createSession({ source: "cli" });
    await t.rt.send(s.id, "make the video");
    const out = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool")[0].content;
    assert.match(out, /binary file .*write_file cannot make it/);
  } finally { await t.close(); }
});

test("a comment added while the worker runs reaches it in the next tool result", async () => {
  const { sessionInboxes } = await import(dist("loop/autonomy.js"));
  const t = await setup();
  try {
    t.mock.script([
      { tool_calls: [call("list_dir", { path: "." })] },
      { tool_calls: [call("list_dir", { path: "." })] },
      { content: "done" },
    ]);
    const s = t.rt.createSession({ source: "cli" });
    let n = 0;
    sessionInboxes.set(s.id, () => (++n === 1 ? ["Use tests/helpers/demo.mjs for the server."] : []));
    await t.rt.send(s.id, "work");
    sessionInboxes.delete(s.id);
    const tools = t.rt.db.getMessages(s.id).filter((m) => m.role === "tool");
    assert.match(tools[0].content, /NEW COMMENT on your card[\s\S]*tests\/helpers\/demo\.mjs/);
    assert.doesNotMatch(tools[1].content, /NEW COMMENT/, "each comment is delivered once");
  } finally { await t.close(); }
});

test("card notebook: discovery instructions first, then the saved notes in every prompt", async () => {
  const { notebookBlock, notesRel, readNotes } = await import(dist("util/cardnotes.js"));
  const d = mkdtempSync(join(tmpdir(), "notes-"));
  assert.equal(notesRel("US0001"), join(".stitap", "notes", "US0001.md"));
  assert.match(notebookBlock(d, "US0001"), /DISCOVERY step[\s\S]*FACTS[\s\S]*MISMATCHES[\s\S]*PLAN[\s\S]*DONE/);
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(d, ".stitap", "notes"), { recursive: true });
  writeFileSync(join(d, notesRel("US0001")), "FACTS\n- #riderId is an input\nDONE\n- index.html markup");
  const b = notebookBlock(d, "US0001");
  assert.match(b, /YOUR CARD NOTEBOOK[\s\S]*#riderId is an input/);
  assert.doesNotMatch(b, /DISCOVERY step/);
  writeFileSync(join(d, notesRel("US0001")), "x".repeat(3000) + "LAST-DONE-LINE");
  assert.match(readNotes(d, "US0001", 1000), /LAST-DONE-LINE$/, "a long notebook keeps its end");
});
