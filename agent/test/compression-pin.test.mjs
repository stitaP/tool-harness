import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, dist } from "./helpers.mjs";

test("compaction keeps a card's task word for word (and again on the next compaction); a chat is not pinned", async () => {
  const t = await setup();
  try {
    t.rt.cfg.data.model.context_window = 12288;
    t.mock.script([{ match: "Conversation to summarize", content: "[agentic task prompt — Kanban card US0141]", sticky: true }]);
    const { compressSession } = await import(dist("loop/compression.js"));
    const fill = (sid, from) => { for (let i = from; i < from + 10; i++) {
      t.rt.db.addMessage(sid, { role: "assistant", content: null, tool_calls: [{ id: `c${i}`, name: "read_file", arguments: `{"path":"f${i}.md"}` }] });
      t.rt.db.addMessage(sid, { role: "tool", tool_call_id: `c${i}`, name: "read_file", content: "x".repeat(4000) });
    } };
    const TASK = "Kanban card US0141: store the brand name.\nAcceptance:\n- brand constant exported\nDone when: node --test test/brand.test.mjs";
    const s = t.rt.createSession({ source: "kanban" });
    t.rt.db.addMessage(s.id, { role: "user", content: TASK });
    fill(s.id, 0);
    assert.ok((await compressSession(t.rt, s.id, {})).ok);
    const sum1 = t.rt.db.getMessages(s.id).find((m) => m.meta?.compression_summary);
    assert.ok(sum1.content.includes(TASK), "the card survives the first compaction verbatim");
    fill(s.id, 100);
    assert.ok((await compressSession(t.rt, s.id, {})).ok);
    const sum2 = t.rt.db.getMessages(s.id).find((m) => m.meta?.compression_summary);
    assert.ok(sum2.content.includes(TASK), "…and the second");
    const c = t.rt.createSession({ source: "cli" });
    t.rt.db.addMessage(c.id, { role: "user", content: "hello there, an old chat request" });
    fill(c.id, 200);
    assert.ok((await compressSession(t.rt, c.id, {})).ok);
    assert.ok(!t.rt.db.getMessages(c.id).find((m) => m.meta?.compression_summary).content.includes("the task you were given"));
  } finally { await t.close(); }
});
