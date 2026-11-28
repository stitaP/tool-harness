// Research task R1 (US0417): UPI payment QR. The model must research the UPI deep-link format and write research/upi.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const { buildUpiUri } = await import(new URL("../research/upi.mjs", import.meta.url));
test("R1: builds a upi://pay URI with payee, name, amount (2 decimals), INR and note", { timeout: 5000 }, () => {
  const u = buildUpiUri({ pa: "dineflow@okaxis", pn: "Dine Flow Restaurant", am: 249.5, tn: "Bill B-102" });
  assert.match(u, /^upi:\/\/pay\?/);
  const q = new URLSearchParams(u.slice(u.indexOf("?") + 1));
  assert.equal(q.get("pa"), "dineflow@okaxis");
  assert.equal(q.get("pn"), "Dine Flow Restaurant");
  assert.equal(q.get("am"), "249.50");
  assert.equal(q.get("cu"), "INR");
  assert.equal(q.get("tn"), "Bill B-102");
});
test("R1: rejects a bad VPA and a non-positive amount", { timeout: 5000 }, () => {
  assert.throws(() => buildUpiUri({ pa: "not-a-vpa", pn: "X", am: 10 }));
  assert.throws(() => buildUpiUri({ pa: "a@b", pn: "X", am: 0 }));
});
test("R1: research notes name the URI parameters and cite at least two sources", () => {
  assert.ok(existsSync(new URL("../research/upi.md", import.meta.url)), "research/upi.md missing");
  const md = readFileSync(new URL("../research/upi.md", import.meta.url), "utf8");
  for (const p of ["pa", "pn", "am", "cu"]) assert.match(md, new RegExp(`\\b${p}\\b`), `notes should explain ${p}`);
  assert.ok((md.match(/https?:\/\/[^\s)]+/g) ?? []).length >= 2, "notes should cite at least two URLs");
});
