// US01522 — run by `npm test -- testReports`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TestReportStore, validateUpload, type UploadInput } from "../src/modules/testReports.ts";

const today = new Date("2026-11-22T00:00:00Z");
const ok: UploadInput = { vendorId: "VEN-001", rawMaterial: "Sprouted ragi flour", batchNo: "RG-2611", labName: "NABL-accredited lab (TODO_OWNER)", reportDate: "2026-11-10",
  fileName: "ragi-RG-2611.pdf", sizeBytes: 420_000, sha256: "a".repeat(64), results: { moisture_pct: "9.8", aflatoxin_ppb: "< 2" } };

test("testReports: a valid upload creates a record waiting for the quality check", () => {
  const s = new TestReportStore();
  const r = s.upload(ok, today);
  assert.equal(r.id, "TR-00001"); assert.equal(r.status, "pending_review");
  assert.deepEqual(s.forVendor("VEN-001").map((x) => x.batchNo), ["RG-2611"]);
  assert.throws(() => s.upload(ok, today), /already uploaded/);
});

test("testReports: bad files and missing metadata are refused with the reasons", () => {
  const bad = validateUpload({ ...ok, fileName: "report.exe", sizeBytes: 11 * 1024 * 1024, batchNo: "", reportDate: "2026-12-30", results: {} }, today);
  assert.ok(bad.some((p) => /file type \.exe/.test(p)));
  assert.ok(bad.some((p) => /larger than 10 MB/.test(p)));
  assert.ok(bad.includes("batchNo is required"));
  assert.ok(bad.includes("reportDate is in the future"));
  assert.ok(bad.some((p) => /test result/.test(p)));
});

test("testReports: the quality check accepts or rejects (with a note), and old accepted reports expire", () => {
  const s = new TestReportStore();
  const a = s.upload(ok, today);
  assert.throws(() => s.review(a.id, "rejected", "QA"), /needs a note/);
  assert.equal(s.review(a.id, "accepted", "QA").status, "accepted");
  assert.throws(() => s.review(a.id, "rejected", "QA", "x"), /already accepted/);
  assert.deepEqual(s.expired(today).length, 0);
  assert.deepEqual(s.expired(new Date("2027-06-30T00:00:00Z")).map((r) => r.id), [a.id]);
});
