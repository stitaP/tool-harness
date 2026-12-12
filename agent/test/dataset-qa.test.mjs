import { test } from "node:test";
import assert from "node:assert/strict";
import { splitPages, cleanPage, isUseful, makeUnits, parsePairs, parseJson, badPair, dedupe, classifySkill, toSft, splitTrainValid, targetPairs } from "../dist/dataset/qa.js";

const body = (n) => `Schema Explorer\nModelers User Guide v 18.1 ${n}\n` + "Insert Wizard lets you add a server, database and tables to the schema. ".repeat(12);
const md = `# Guide\n\n## Page 1\n\ncover\n\n---\n\n## Page 2\n\n${"Copyright and Redistribution and use in source and binary forms ".repeat(10)}\n\n---\n\n## Page 3\n${body(3)}\n---\n\n## Page 4\n${body(4)}\n`;

test("pages split, headers dropped, junk pages skipped", () => {
  const pages = splitPages(md);
  assert.deepEqual(pages.map((p) => p.n), [1, 2, 3, 4]);
  assert.ok(!cleanPage(pages[2].text).includes("Modelers User Guide v"));
  assert.equal(isUseful(cleanPage(pages[0].text)), false);
  assert.equal(isUseful(cleanPage(pages[1].text)), false);
  const units = makeUnits(pages);
  assert.equal(units.length, 1);
  assert.deepEqual(units[0].pages, [3, 4]);
  assert.equal(units[0].title, "Schema Explorer");
});

test("table-of-contents pages are not useful", () => {
  const toc = Array.from({ length: 12 }, (_, i) => `Topic ${i} ${".".repeat(60)} ${i + 10}`).join("\n");
  assert.equal(isUseful(cleanPage(toc)), false);
});

test("model replies parse: fenced, wrapped, and cut off", () => {
  const good = '[{"question":"Name all AS products?","answer":"AS Modeling Studio and more.","type":"list","topic":"as products"}]';
  assert.equal(parsePairs("```json\n" + good + "\n```").length, 1);
  assert.equal(parsePairs("<think>x</think>" + good)[0].type, "list");
  assert.equal(parsePairs('{"pairs":' + good + "}").length, 1);
  const cut = '[{"question":"a question here","answer":"an answer that is long enough","type":"fact","topic":"t"},{"question":"second","answer":"trunc';
  assert.equal(parsePairs(cut).length, 1);
  assert.equal(parseJson("nothing"), null);
});

test("filters reject answers that point at the page, and near-duplicate questions", () => {
  const ok = { question: "How can I start AS on Windows?", answer: "Run wlserver.exe -r <repository path> <port number> from the server folder.", type: "howto", topic: "start" };
  assert.equal(badPair(ok), null);
  assert.match(badPair({ ...ok, answer: "As described in the passage, run wlserver.exe." }), /points at the page/);
  assert.match(badPair({ ...ok, question: "What does page 5 say about AS?" }), /points at the page/);
  assert.match(badPair({ ...ok, answer: "AS does not specify any value for this setting." }), /silent/);
  const d = dedupe([ok, { ...ok, question: "How can I start AS on Windows??", answer: "Another wording of the same command wlserver.exe -r path port." }, { ...ok, question: "Name all AS products", answer: "AS Modeling Studio, Excel Add-in, Load Balancer, Sample Model." }]);
  assert.equal(d.length, 2);
});

test("skill classification, SFT rows and the held-out paraphrase split", () => {
  assert.equal(classifySkill("Server Console cache ldap authentication connections"), "admin_ops");
  assert.equal(classifySkill("measure data map formula function rule domain"), "modeler_measures_rules");
  assert.equal(classifySkill("schema dimension hierarchy member"), "modeler_hierarchies");
  const mk = (q, topic) => ({ question: q, answer: "An answer that is long enough to be kept here.", type: "fact", topic, unit: "m_p5", pages: [5], by: "a", checkedBy: "b", verdict: "pass", score: 5, skill: "modeler_hierarchies" });
  const rows = ["one", "two", "three", "four"].map((w) => mk(`Question about ${w} thing?`, "as products"));
  const s0 = toSft(rows[0], "Modeler User Guide", 0);
  assert.equal(s0.messages.length, 3);
  assert.equal(s0.messages[0].role, "system");
  assert.equal(toSft(rows[0], "g", 1).messages.length, 2);
  const { train, valid } = splitTrainValid(rows);
  assert.equal(train.length + valid.length, 4);
  assert.ok(valid.length >= 1 && train.length >= 3);
  assert.equal(splitTrainValid(rows.slice(0, 2)).valid.length, 0);
  assert.ok(targetPairs(100) === 6 && targetPairs(99999) === 16);
});
