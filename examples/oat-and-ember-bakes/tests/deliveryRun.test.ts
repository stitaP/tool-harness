import { test } from "node:test";
import assert from "node:assert/strict";
import { DeliveryBook, MAX_WRONG_CODES } from "../src/modules/deliveryRun.ts";

const now = new Date("2026-11-23T11:00:00+05:30");
const order = { order_id: "WEB-00002", customer: "Ravi", phone: "9876501234", address: "Sample Nagar 530000", packs: 1 };

test("add: packed, 4-digit code required, code never returned, no duplicates", () => {
  const b = new DeliveryBook();
  assert.throws(() => b.add(order, "123", now), /4 digits/);
  assert.throws(() => b.add(order, "12a4", now), /4 digits/);
  const d = b.add(order, "4821", now);
  assert.equal(d.status, "packed"); assert.equal(d.tries, 0);
  assert.equal(JSON.stringify(b.list()).includes("4821"), false);
  assert.equal(JSON.stringify(b.get(order.order_id)).includes("4821"), false);
  assert.throws(() => b.add(order, "1111", now), /already/);
  assert.throws(() => b.add({ ...order, order_id: "X", packs: 0 }, "1111", now), /packs/);
});

test("dispatch → deliver with the right code; transitions are guarded", () => {
  const b = new DeliveryBook(); b.add(order, "4821", now);
  assert.throws(() => b.deliver(order.order_id, "4821", now), /not out for delivery/);
  assert.throws(() => b.dispatch(order.order_id, " ", now), /van/);
  assert.equal(b.dispatch(order.order_id, "EV-01", now).status, "out_for_delivery");
  assert.throws(() => b.dispatch(order.order_id, "EV-01", now), /not packed/);
  assert.throws(() => b.deliver(order.order_id, "0000", now), /wrong code/);
  const d = b.deliver(order.order_id, "4821", now);
  assert.equal(d.status, "delivered"); assert.equal(d.van, "EV-01");
  assert.deepEqual(d.history.map((h) => h.status), ["packed", "out_for_delivery", "delivered"]);
  assert.throws(() => b.fail(order.order_id, "x", now), /not out for delivery/);
});

test("three wrong codes → needs_call; retry resets tries", () => {
  const b = new DeliveryBook(); b.add(order, "4821", now); b.dispatch(order.order_id, "EV-02", now);
  for (let i = 1; i < MAX_WRONG_CODES; i++) { assert.throws(() => b.deliver(order.order_id, "0000", now), /^Error: wrong code$/); assert.equal(b.get(order.order_id).tries, i); }
  assert.throws(() => b.deliver(order.order_id, "0000", now), /call the customer/);
  assert.equal(b.get(order.order_id).status, "needs_call");
  const r = b.retry(order.order_id, now);
  assert.equal(r.status, "packed"); assert.equal(r.tries, 0);
});

test("fail needs a reason; retry only from failed or needs_call; unknown orders", () => {
  const b = new DeliveryBook(); b.add(order, "4821", now);
  assert.throws(() => b.retry(order.order_id, now), /only failed/);
  b.dispatch(order.order_id, "EV-01", now);
  assert.throws(() => b.fail(order.order_id, "", now), /why/);
  const f = b.fail(order.order_id, "Customer not at home", now);
  assert.equal(f.status, "failed"); assert.equal(f.reason, "Customer not at home");
  assert.equal(b.retry(order.order_id, now).status, "packed");
  assert.throws(() => b.get("WEB-99999"), /unknown delivery/);
});
