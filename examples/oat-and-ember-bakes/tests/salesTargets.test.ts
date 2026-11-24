import { test } from "node:test";
import assert from "node:assert/strict";
import { achievement, leaderboard } from "../src/modules/salesTargets.ts";

const sales = [
  { rep: "Anil", date: "2026-11-02", amountInr: 30000 }, { rep: "Anil", date: "2026-11-20", amountInr: 30000 },
  { rep: "Bina", date: "2026-11-10", amountInr: 10000 }, { rep: "Bina", date: "2026-10-30", amountInr: 99999 },
];

test("achievement: sales outside the month ignored, over target, zero target, sorted by %", () => {
  const rows = achievement([{ rep: "Bina", month: "2026-11", targetInr: 40000 }, { rep: "Anil", month: "2026-11", targetInr: 50000 }, { rep: "Chitra", month: "2026-11", targetInr: 0 }, { rep: "Anil", month: "2026-10", targetInr: 1 }], sales, "2026-11");
  assert.deepEqual(rows, [
    { rep: "Anil", targetInr: 50000, salesInr: 60000, pct: 120, gapInr: 0 },
    { rep: "Bina", targetInr: 40000, salesInr: 10000, pct: 25, gapInr: 30000 },
    { rep: "Chitra", targetInr: 0, salesInr: 0, pct: 0, gapInr: 0 },
  ]);
});

test("leaderboard: the month's sales per rep, highest first", () => {
  assert.deepEqual(leaderboard(sales, "2026-11"), [{ rep: "Anil", salesInr: 60000 }, { rep: "Bina", salesInr: 10000 }]);
  assert.deepEqual(leaderboard(sales, "2026-12"), []);
});
