import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeUnits, splitPages, unitHash, splitKeepingValid, buildManifest, writeDataset, readUnits, readManifest, acceptPair } from "../dist/dataset/qa.js";
import { diffUnits, overlap, snapshotDataset } from "../dist/dataset/update.js";
import { pickExcerpt, toGrounded, buildGrounded, distractorUnits, GROUNDED_SYSTEM, ABSTAIN_ANSWERS, blocks } from "../dist/dataset/grounded.js";

const para = (topic, n) => Array.from({ length: n * 2 }, (_, i) => `${topic} setting ${i} controls the ${topic}${i}alpha ${topic}${i}beta ${topic}${i}gamma behaviour of AnalyticServer, default value ${i * 10 + 5}, see the ${topic} dialog.`).join("\n");
const page = (n, body) => `## Page ${n}\n${body}\n`;
const manual = (bodies) => bodies.map((b, i) => page(i + 5, b)).join("\n");
const unitsOf = (bodies) => makeUnits(splitPages(manual(bodies)), { from: 5, prefix: "m" });
const A = para("Cache", 14), B = para("Security", 14), C = para("Hierarchy", 14), D = para("Schema", 14);

test("unchanged text is matched even when page numbers shift", () => {
  const old = unitsOf([A, B, C]);
  const shifted = unitsOf(["Preface text that is long enough to be a section on its own. ".repeat(40), A, B, C]);
  const d = diffUnits(old, shifted);
  assert.equal(d.same.length, 3);
  assert.equal(d.removed.length, 0);
  assert.equal(d.added.length, 1);
  assert.notEqual(d.same[0].old.id, d.same[0].now.id); // ids moved, content matched
});

test("a changed section is revised, a new one is added, a deleted one is removed", () => {
  const old = unitsOf([A, B, C]);
  const changedB = B.replace("default value 15", "default value 999").replace("default value 25", "default value 1999");
  const now = unitsOf([A, changedB, D]);
  const d = diffUnits(old, now);
  assert.equal(d.same.length, 1);
  assert.equal(d.revised.length, 1);
  assert.ok(d.revised[0].similarity > 0.6);
  assert.equal(d.added.length, 1);
  assert.equal(d.removed.length, 1);
  assert.ok(overlap(A, A) === 1 && overlap(A, B) < 0.5);
});

test("held-out questions stay held-out; only new questions in changed sections are split afresh", () => {
  const mk = (q, unit, topic) => ({ question: q, answer: "a", type: "fact", topic, unit, pages: [1], by: "x", checkedBy: "y", verdict: "pass", score: 5, skill: "s" });
  const rows = [mk("old valid", "u1", "t1"), mk("old train", "u1", "t1"), mk("new1", "u2", "t2"), mk("new2", "u2", "t2"), mk("new3", "u2", "t2"), mk("new4", "u2", "t2")];
  const s = splitKeepingValid(rows, new Set(["old valid"]), (r) => r.unit === "u2");
  assert.ok(s.valid.some((r) => r.question === "old valid"));
  assert.ok(s.train.some((r) => r.question === "old train"));
  assert.equal(s.valid.filter((r) => r.unit === "u2").length, 1);
});

test("acceptPair keeps, rewrites or drops by the checker's verdict", () => {
  const p = { question: "What is the default Maximum Rows Returned value?", answer: "The default Maximum Rows Returned value is 16384 rows.", type: "fact", topic: "t" };
  assert.match(acceptPair(p, { verdict: "pass", score: 5 }, 4).pair.answer, /16384/);
  assert.equal(acceptPair(p, { verdict: "fix", score: 5, answer: "The default Maximum Rows Returned value is 32768 rows." }, 4).pair.answer, "The default Maximum Rows Returned value is 32768 rows.");
  assert.ok(acceptPair(p, { verdict: "reject", score: 1, reason: "changed" }, 4).why);
  assert.ok(acceptPair(p, undefined, 4).why);
});

test("snapshot records sections, refuses a manual the dataset was not made from", () => {
  const dir = mkdtempSync(join(tmpdir(), "ds-"));
  const doc = join(dir, "m.md"); writeFileSync(doc, manual([A, B, C]));
  const units = unitsOf([A, B, C]);
  writeFileSync(join(dir, "qa_verified.jsonl"), JSON.stringify({ question: "q", answer: "a", type: "fact", topic: "t", unit: units[0].id, pages: units[0].pages }) + "\n");
  assert.equal(snapshotDataset(doc, dir, "G", 5).units, units.length);
  assert.equal(readUnits(dir).length, units.length);
  assert.equal(readManifest(dir).units[units[0].id].hash, unitHash(units[0]));
  writeFileSync(join(dir, "qa_verified.jsonl"), JSON.stringify({ question: "q", unit: "m_p999", pages: [999] }) + "\n");
  assert.throws(() => snapshotDataset(doc, dir, "G", 5), /not the manual/);
});

test("excerpt picks the paragraphs that match, and stays short", () => {
  const text = [para("Cache", 3), "Maximum Rows Returned is entered as U for unlimited and defaults to 16384.", para("Security", 3), para("Schema", 3)].join("\n\n");
  const ex = pickExcerpt(text, "What is the default of Maximum Rows Returned? 16384", 300);
  assert.match(ex, /16384/);
  assert.ok(ex.length <= 520);
  assert.ok(blocks(text).length >= 4);
});

test("grounded rows carry the answer's source, a distractor, and abstain rows carry none", () => {
  const us = unitsOf([A, B, C, D]);
  const map = new Map(us.map((u) => [u.id, u]));
  const v = { question: "What is the default value of Cache setting 3?", answer: "The default value is 35.", type: "fact", topic: "cache default", unit: us[0].id, pages: us[0].pages, by: "x", checkedBy: "y", verdict: "pass", score: 5, skill: "s" };
  const opts = { chars: 900, distractors: 1, abstainRatio: 0, maxRowChars: 4000 };
  const r = toGrounded(v, map, us, opts, "G");
  assert.equal(r.messages[0].content, GROUNDED_SYSTEM);
  assert.match(r.messages[1].content, /Guide excerpts:/);
  assert.match(r.messages[1].content, /Cache setting 3/);
  assert.match(r.messages[1].content, /\[2\]/);                         // a distractor is present
  assert.equal(r.messages[2].content, v.answer);
  const v2 = { ...v, answer: "Cache3alpha Cache3beta Cache3gamma apply to this setting only." };
  const ab = toGrounded(v2, map, us, { ...opts, abstainRatio: 1 }, "G");
  assert.ok(ABSTAIN_ANSWERS.includes(ab.messages[2].content));
  assert.ok(!/Cache3alpha/.test(ab.messages[1].content));  // the gold excerpt is withheld
  assert.equal(ab.abstain, true);
  assert.equal(toGrounded(v, map, us, { ...opts, maxRowChars: 200 }, "G"), null); // too long for the trainer's context
  assert.ok(distractorUnits(v.question, us, new Set([us[0].id]), 2).every((u) => u.id !== us[0].id));
});

test("writeDataset writes closed-book, grounded, held-out grounded, manifest and units", () => {
  const dir = mkdtempSync(join(tmpdir(), "ds-"));
  const us = unitsOf([A, B, C]);
  const rows = [];
  for (const u of us) for (let i = 0; i < 4; i++) rows.push({ question: `What does ${u.id} setting ${i} do in AS?`, answer: `It controls setting ${i}.`, type: "fact", topic: `${u.id} topic`, unit: u.id, pages: u.pages, by: "x", checkedBy: "y", verdict: "pass", score: 5, skill: "s" });
  const valid = rows.filter((_, i) => i % 4 === 0), train = rows.filter((_, i) => i % 4 !== 0);
  const w = writeDataset(dir, us, rows, { train, valid }, { guideName: "G", docName: "G", noSystemRatio: 0.3, grounded: 0.5, abstain: 0.2 });
  const lines = (f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines("sft_valid.jsonl").length, valid.length);
  assert.equal(lines("sft_valid_grounded.jsonl").length, valid.length);
  const tr = lines("sft_train.jsonl");
  assert.equal(tr.filter((r) => r.mode === "grounded").length, w.grounded);
  assert.ok(w.grounded > 0 && w.grounded < train.length);
  assert.ok(!lines("sft_valid_grounded.jsonl").some((r) => r.abstain));
  assert.ok(existsSync(join(dir, "manifest.json")) && existsSync(join(dir, "units.jsonl")));
  // a held-out question never appears among grounded training rows
  const vq = new Set(valid.map((r) => r.question));
  assert.ok(!tr.some((r) => r.mode === "grounded" && vq.has(r.question)));
  assert.equal(buildGrounded(train, us, 0, {}, "G").length, 0);
});

test("a fix with a corrected answer is kept at a lower score when asked", () => {
  const p = { question: "How do I start AS on Windows from a command prompt?", answer: "Run wlserver.exe -r <repository path> <port number>.", type: "howto", topic: "start" };
  const r = { verdict: "fix", score: 3, answer: "Run wlserver.exe -r <repository path> <port number> -safe to start in safe mode, or without -safe normally." };
  assert.ok(acceptPair(p, r, 4).why);                       // default: dropped
  assert.match(acceptPair(p, r, 4, 2).pair.answer, /-safe/); // update re-check: kept and rewritten
});

test("an abstain row never uses an excerpt that contains the answer", () => {
  const us = unitsOf([A, B, C, D]);
  const map = new Map(us.map((u) => [u.id, u]));
  const v = { question: "What does Security setting 2 control?", answer: "Security setting 2 controls the Security2alpha Security2beta Security2gamma behaviour of AnalyticServer, default value 25.", type: "fact", topic: "t", unit: us[1].id, pages: us[1].pages, by: "x", checkedBy: "y", verdict: "pass", score: 5, skill: "s" };
  const r = toGrounded(v, map, us, { chars: 900, distractors: 1, abstainRatio: 1, maxRowChars: 6000 }, "G");
  assert.equal(r.abstain, true);
  assert.ok(!/Security2alpha/.test(r.messages[1].content));
});
