import { test } from "node:test";
import assert from "node:assert/strict";
import { planHybrid, isLocal, hybridSummary } from "../dist/kanban/hybrid.js";

const card = (o) => ({ id: o.key, key: o.key, title: o.title, body: o.body ?? "", status: "ready", type: "task", depends_on: [], test_cmd: o.test, attempts: o.attempts ?? 0, same_failures: o.same ?? 0, files: o.files, assignee: o.assignee });

test("isLocal: no assignee or 'local' is the local model; any other name is external", () => {
  assert.equal(isLocal({}), true); assert.equal(isLocal({ assignee: "local" }), true); assert.equal(isLocal({ assignee: "claude" }), false);
});

test("planHybrid: self-contained module cards stay local, UI / security / money / untested go external", () => {
  const picks = planHybrid([
    card({ key: "A", title: "Finance summary module: GST split of order totals", test: "node --test tests/finance.test.ts" }),
    card({ key: "B", title: "User registration and login with sessions", test: "node --test tests/auth.test.ts" }),
    card({ key: "C", title: "Delivery team mobile screen", test: "node --test tests/x.test.ts" }),
    card({ key: "D", title: "Support ticket states", body: "" }),
    card({ key: "E", title: "Pickup status helper", test: "node --test t", same: 2 }),
  ]);
  const who = Object.fromEntries(picks.map((p) => [p.key, p.assignee]));
  assert.deepEqual(who, { A: "local", B: "claude", C: "claude", D: "claude", E: "claude" });
  assert.match(picks.find((p) => p.key === "D").reasons.join(), /no test command/);
  assert.match(hybridSummary(picks), /local model: 1 card/);
});

import { setup } from "./helpers.mjs";

test("hybrid: a blocked local card goes to kanban.escalate_to; external cards are skipped by ready(); missing tests stay with a person", async () => {
  const t = await setup("kanban:\n  import_draft: false\n  escalate_to: claude\n");
  try {
    const K = t.rt.kanban;
    const epic = K.create({ title: "Apps", type: "epic" });
    const a = K.create({ title: "Finance module", parent: epic.key, test_cmd: "node --test tests/f.test.ts" });
    const b = K.create({ title: "Login screen", parent: epic.key, assignee: "claude" });
    assert.deepEqual(K.ready().map((c) => c.key), [a.key]);          // the external card is not the local workers'
    K.update(a.key, { status: "blocked" }, { by: "worker", reason: "goal not completed" });
    const esc = K.get(a.key);
    assert.equal(esc.status, "ready"); assert.equal(esc.assignee, "claude");
    assert.match(esc.comments.at(-1).text, /handed to claude/);
    assert.deepEqual(K.ready().map((c) => c.key), []);                  // now nobody local takes it
    const c = K.create({ title: "Sales module", parent: epic.key, test_cmd: "node --test tests/s.test.ts" });
    K.update(c.key, { status: "blocked" }, { by: "system", reason: "test files missing" });
    assert.equal(K.get(c.key).status, "blocked");                       // a person must add the tests first
    void b;
  } finally { await t.close?.(); }
});

import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

test("hybrid: a card handed to an external worker or closed gives up its commit-key lock; another card's lock stays", async () => {
  const t = await setup("kanban:\n  import_draft: false\n");
  try {
    const K = t.rt.kanban;
    const epic = K.create({ title: "Apps", type: "epic" });
    const a = K.create({ title: "Finance module", parent: epic.key, test_cmd: "node --test tests/f.test.ts" });
    const b = K.create({ title: "Sales module", parent: epic.key, test_cmd: "node --test tests/s.test.ts" });
    const gd = join(K.cwdOf(K.get(a.key)), ".git"); mkdirSync(gd, { recursive: true });
    const lock = join(gd, "stitap-card");
    K.update(a.key, { status: "running" });
    writeFileSync(lock, a.key);
    K.update(b.key, { status: "done" });
    assert.equal(existsSync(lock), true);                                // b's change does not touch a's lock
    K.update(a.key, { assignee: "claude" });
    assert.equal(existsSync(lock), false);                               // handed to claude: the lock is released
    writeFileSync(lock, b.key); K.update(b.key, { status: "ready" });
    assert.equal(existsSync(lock), false);                               // re-queued: released too
  } finally { await t.close?.(); }
});
