import { test } from "node:test";
import assert from "node:assert/strict";
import { gstIncluded, dailySummary } from "../src/modules/finance.ts";

test("gstIncluded: the 18% inside an inclusive price", () => { assert.equal(gstIncluded(118), 18); assert.equal(gstIncluded(0), 0); assert.equal(gstIncluded(105, 5), 5); });

test("dailySummary: paid, pending and refunded lines of one day; other dates ignored", () => {
  const s = dailySummary([
    { order_id: "A", total_inr: 590, status: "paid", date: "2026-11-23" },
    { order_id: "B", total_inr: 236, status: "paid", date: "2026-11-23" },
    { order_id: "C", total_inr: 380, status: "pending_payment", date: "2026-11-23" },
    { order_id: "D", total_inr: 320, status: "refunded", refunded_inr: 320, date: "2026-11-23" },
    { order_id: "E", total_inr: 999, status: "paid", date: "2026-11-22" },
  ], "2026-11-23");
  assert.deepEqual(s, { date: "2026-11-23", orders: 4, paid: 2, pending: 1, grossInr: 1146, refundsInr: 320, netInr: 826, gstInr: 126, pendingInr: 380 });
});

test("dailySummary: an empty day is all zeros", () => {
  assert.deepEqual(dailySummary([], "2026-11-23"), { date: "2026-11-23", orders: 0, paid: 0, pending: 0, grossInr: 0, refundsInr: 0, netInr: 0, gstInr: 0, pendingInr: 0 });
});
