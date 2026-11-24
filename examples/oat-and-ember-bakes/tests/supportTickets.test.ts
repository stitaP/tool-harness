import { test } from "node:test";
import assert from "node:assert/strict";
import { TicketDesk, FIRST_RESPONSE_HOURS } from "../src/modules/supportTickets.ts";

const t0 = new Date("2026-11-23T10:00:00+05:30");
const at = (h: number) => new Date(t0.getTime() + h * 3_600_000);

test("open: numbered ids, open status, first reply due in 4 hours, input checked", () => {
  const d = new TicketDesk();
  const a = d.open({ customer: "Meena", phone: "9811122233", subject: "Where is my order?", channel: "phone", order_id: "WEB-00002" }, t0);
  const b = d.open({ customer: "Kiran", subject: "Delivery area", channel: "email" }, t0);
  assert.equal(a.id, "T-00001"); assert.equal(b.id, "T-00002"); assert.equal(a.status, "open"); assert.equal(a.order_id, "WEB-00002");
  assert.equal(Date.parse(a.firstResponseDue) - t0.getTime(), FIRST_RESPONSE_HOURS * 3_600_000);
  assert.throws(() => d.open({ customer: "", subject: "x", channel: "chat" }, t0), /name/);
  assert.throws(() => d.open({ customer: "A", subject: " ", channel: "chat" }, t0), /subject/);
  assert.throws(() => d.open({ customer: "A", subject: "x", channel: "fax" as never }, t0), /channel/);
});

test("assign, reply (first reply time kept), resolve needs a note, reopen only from resolved", () => {
  const d = new TicketDesk();
  const { id } = d.open({ customer: "Meena", subject: "Late", channel: "chat" }, t0);
  assert.equal(d.assign(id, "Divya").status, "in_progress");
  assert.throws(() => d.assign(id, " "), /agent/);
  const r1 = d.reply(id, "Divya", "On its way", at(1));
  d.reply(id, "Divya", "Delivered?", at(2));
  assert.equal(d.get(id).firstResponseAt, r1.firstResponseAt);
  assert.equal(d.get(id).messages.length, 2);
  assert.throws(() => d.reply(id, "Divya", "", at(2)), /text/);
  assert.throws(() => d.reopen(id, at(3)), /not resolved/);
  assert.throws(() => d.resolve(id, "", at(3)), /note/);
  const done = d.resolve(id, "Delivered", at(3));
  assert.equal(done.status, "resolved"); assert.equal(done.resolution, "Delivered");
  assert.throws(() => d.resolve(id, "again", at(3)), /already/);
  assert.throws(() => d.reply(id, "Divya", "hi", at(3)), /resolved/);
  assert.throws(() => d.assign(id, "Divya"), /resolved/);
  const re = d.reopen(id, at(4));
  assert.equal(re.status, "open"); assert.equal(re.resolution, undefined);
});

test("overdue: only unanswered, unresolved tickets past 4 hours", () => {
  const d = new TicketDesk();
  const a = d.open({ customer: "A", subject: "a", channel: "chat" }, t0);
  const b = d.open({ customer: "B", subject: "b", channel: "chat" }, t0);
  const c = d.open({ customer: "C", subject: "c", channel: "chat" }, t0);
  d.reply(b.id, "Divya", "hello", at(1));
  d.resolve(c.id, "done", at(1));
  assert.deepEqual(d.overdue(at(3)).map((t) => t.id), []);
  assert.deepEqual(d.overdue(at(5)).map((t) => t.id), [a.id]);
});

test("copies, unknown ids", () => {
  const d = new TicketDesk();
  const a = d.open({ customer: "A", subject: "a", channel: "walk-in" }, t0);
  a.messages.push({ by: "x", text: "y", at: "" }); a.status = "resolved";
  assert.equal(d.get(a.id).messages.length, 0); assert.equal(d.get(a.id).status, "open");
  assert.equal(d.list().length, 1);
  assert.throws(() => d.get("T-99999"), /unknown ticket/);
});
