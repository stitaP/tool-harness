import { test } from "node:test";
import assert from "node:assert/strict";
import { keyFacts, recallOf, looping, summarize, factorTable, decideNext, buildLessons, lessonsPromptText, lessonsMarkdown } from "../dist/finetune/analyze.js";

const H = { rank: 16, alpha: 32, lr: 2e-4, epochs: 3, batch: 4, layers: 12, maxLen: 768 };
const item = (o) => ({ id: "i" + Math.random(), kind: "valid", question: "q", reference: "r", answer: "a", score: 80, judged: true, recall: 80, loop: false, truncated: false, type: "fact", page: 10, topic: "t", unit: "u", refChars: 200, keyFacts: 2, paraphrases: 3, ...o });

test("key facts and recall", () => {
  const ref = "Run wlserver.exe -r <repository path> 8080. Default Maximum Connections is 256; set AS_CERT_SUBJECT. Many-to-many >-< is not valid.";
  const ks = keyFacts(ref);
  for (const k of ["wlserver.exe", "256", "as_cert_subject", ">-<", "8080"]) assert.ok(ks.includes(k), k);
  assert.equal(recallOf("Use wlserver.exe with 256 connections", ref) > 0, true);
  assert.equal(recallOf("anything", "no facts here at all"), null);
  assert.equal(looping("abc defg hijk lmn ".repeat(5)), true);
  assert.equal(looping("a normal short answer"), false);
});

test("summary separates held-out from training questions", () => {
  const s = summarize([item({ score: 90 }), item({ score: 40 }), item({ kind: "probe", score: 95 }), item({ kind: "probe", score: 85 })]);
  assert.equal(s.valid.n, 2); assert.equal(s.valid.passRate, 0.5); assert.equal(s.probe.passRate, 1); assert.equal(s.pass, 3);
});

test("factor table finds that paraphrase count and long answers matter", () => {
  const items = [];
  for (let i = 0; i < 8; i++) items.push(item({ paraphrases: 1, refChars: 1500, score: 30 }));
  for (let i = 0; i < 8; i++) items.push(item({ paraphrases: 4, refChars: 200, score: 90 }));
  const f = factorTable(items);
  const para = f.find((x) => x.factor.startsWith("paraphrases"));
  assert.ok(para.finding && para.spread >= 0.9);
  const l = buildLessons(null, { round: 1, hyper: H, trainPairs: 100, stats: summarize(items) }, items);
  assert.ok(l.recommendations.paraphrasesPerFact >= 4);
  assert.equal(l.recommendations.maxAnswerChars, 900);
  assert.match(lessonsPromptText(l), /differently worded/);
  assert.match(lessonsMarkdown(l, "Guide"), /Do this the next time/);
});

test("next-round decisions follow the evidence", () => {
  const under = summarize([item({ kind: "probe", score: 30 }), item({ kind: "probe", score: 40 }), item({ score: 20 })]);
  const a = decideNext(H, under, []);
  assert.equal(a.hyper.epochs, 5); assert.equal(a.augment, false);
  const gap = summarize([...Array(6).fill(0).map(() => item({ kind: "probe", score: 95 })), ...Array(6).fill(0).map(() => item({ score: 30 }))]);
  const b = decideNext(H, gap, []);
  assert.equal(b.hyper.epochs, 3); assert.equal(b.augment, true); assert.match(b.actions[0], /not generalised/);
  const loopy = summarize([item({ kind: "probe", score: 95, loop: true }), item({ score: 95 })]);
  assert.ok(decideNext(H, loopy, []).hyper.lr < H.lr);
});
