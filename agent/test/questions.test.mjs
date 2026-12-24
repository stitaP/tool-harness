import { test } from "node:test"; import assert from "node:assert/strict";
import { hasTerm, keyedLists, copiedRun, capRepeats, sortReply, writeQuestions, blindCheck, plainText } from "../dist/dataset/questions.js";
test("required terms: numbers, number words, separators, plurals", () => {
  assert.ok(hasTerm("over 27,000 units", "27000")); assert.ok(!hasTerm("over 270001", "27000")); assert.ok(!hasTerm("15000 sold", "150")); assert.ok(hasTerm("the three best", "3")); assert.ok(hasTerm("at 20", "20.0")); assert.ok(!hasTerm("at 20.5", "20"));
  assert.ok(hasTerm("each country", "countries")); assert.ok(hasTerm("a brand", "brands")); assert.ok(!hasTerm("the profit", "Gross Margin")); assert.equal(plainText("two\u2011row \u2018x\u2019"), "two-row 'x'");
});
test("replies: valid, grouped, cut off, stray quotes", () => {
  assert.deepEqual(keyedLists('{"a1":["first question","second question"]}', ["a1"]).a1.length, 2);
  assert.equal(keyedLists('{"a1":{"direct":["first question"],"terse":["second question"]}}', ["a1"]).a1.length, 2);
  const cut = keyedLists('{"a1": [\n"what is the first one?",\n"what is the "second" one?"\n],\n"a2": [\n"how about the third one?",\n"and a cut off fo', ["a1", "a2"]);
  assert.equal(cut.a1.length, 2); assert.ok(cut.a2.length >= 1);
});
test("copied phrases do not count required names", () => {
  assert.ok(copiedRun("List the items where the total is above 5", "List the items where the total is above 5 please") >= 6);
  assert.ok(copiedRun("Gross Margin over 5 for United States?", "Return Gross Margin 5 United States", ["Gross Margin", "5", "United States"]) < 3);
});
test("a stock sentence is capped", () => {
  const l = Array.from({ length: 20 }, (_, i) => ({ id: "a", question: `What I pasted is wrong here. Need number ${i} thing ${"abcdefghijklmnopqrst"[i]}.` }));
  const r = capRepeats(l, 2); assert.equal(r.keep.length, 2); assert.equal(r.drop.length, 18);
});
test("only the missing specs are asked again, and a failure splits the batch", async () => {
  const seen = []; const specs = ["s1", "s2"].map((id, i) => ({ id, text: `ask for the value ${i + 5}`, must: [String(i + 5)] }));
  const r = await writeQuestions(async (_s, u) => { const ids = [...u.matchAll(/^(s\d):/gm)].map((m) => m[1]); seen.push(ids.join()); if (seen.length === 1) return '{"s1":["give me 5 now please","where can 5 be found"],"s2":["give me 66 now please"]}'; return '{"s2":["is 6 the one I need","show whatever has 6 in it"]}'; }, specs, { per: 2, min: 2 });
  assert.deepEqual(seen, ["s1,s2", "s2"]); assert.equal(r.keep.length, 4); assert.equal(r.short.length, 0); assert.equal(r.why["a required number or name was missing or changed"], 1);
  let n = 0; const calls = []; await writeQuestions(async (_s, u) => { calls.push([...u.matchAll(/^s\d:/gm)].length); if (n++ === 0) throw new Error("timed out"); return ""; }, specs, { per: 2, rounds: 0 }); assert.deepEqual(calls, [2, 1, 1]);
});
test("blind check keeps agreeing wordings and falls back to the next checker", async () => {
  const items = [{ id: "a", question: "highest", label: "top" }, { id: "b", question: "lowest", label: "top" }];
  const ok = async (_s, u) => JSON.stringify(Object.fromEntries(u.split("\n").map((l) => [l.split(".")[0], l.includes("highest") ? "top" : "bottom"])));
  const r = await blindCheck([async () => "no", ok], { top: "x", bottom: "y" }, items, 1); assert.equal(r.keep.length, 1); assert.equal(r.drop[0].said, "bottom"); assert.equal(r.checker, 1);
});
test("pacing never exceeds the limit, halves on a timeout, and recovers", async () => {
  const { paced } = await import("../dist/dataset/questions.js"); let busy = 0, peak = 0, bad = true;
  const p = paced(async () => { busy++; peak = Math.max(peak, busy); await new Promise((r) => setTimeout(r, 2)); busy--; if (bad) throw new Error("x timed out"); return "ok"; }, 4);
  await Promise.allSettled(Array.from({ length: 4 }, () => p("", ""))); assert.equal(peak, 4); assert.equal(p.limit(), 2);
  bad = false; peak = 0; await Promise.all(Array.from({ length: 4 }, () => p("", ""))); assert.ok(peak <= 3); for (let i = 0; i < 30; i++) await p("", ""); assert.equal(p.limit(), 4);
});
test("a checker that finds nearly everything unclear is not believed", async () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: "a" + i, question: "highest " + i, label: "top" })); const all = (l) => async (_s, u) => JSON.stringify(Object.fromEntries(u.split("\n").map((x) => [x.split(".")[0], l])));
  const r = await blindCheck([all("unclear"), all("top")], { top: "x", bottom: "y" }, items, 1); assert.equal(r.keep.length, 10); assert.equal(r.checker, 1);
  await assert.rejects(blindCheck([all("unclear")], { top: "x" }, items, 1));
});

// ---- regressions: each of these happened once and must not come back
import { readResults, parseJson, runTasks, AskNext } from "../dist/dataset/qa.js"; import { requiredTerms, reword } from "../dist/dataset/questions.js";
const agent = (name) => ({ name, prov: {}, maxOut: 1, fails: 0, benched: false, calls: 0, ms: 0 });
test("a cut-off results list keeps its complete items", () => {
  assert.deepEqual(parseJson('{"results":[{"i":0,"ok":true},{"i":1,"ok":false,"why":"a } in text"},{"i":2,"o').results.map((x) => x.i), [0, 1]);
});
test("incomplete verdicts and reject-everything verdicts are not believed at once", () => {
  const no = JSON.stringify({ results: [0, 1, 2, 3].map((i) => ({ i, ok: false })) }), bad = (x) => x.ok !== true;
  assert.throws(() => readResults('{"results":[{"i":0,"ok":true}]}', 4, "k1", bad), AskNext);
  assert.throws(() => readResults(no, 4, "k2", bad), AskNext); assert.throws(() => readResults(no, 4, "k2", bad), AskNext); assert.equal(readResults(no, 4, "k2", bad).length, 4);
  assert.equal(readResults(no.replace("false", "true"), 4, "k3", bad).length, 4);
});
test("a task that needs another opinion goes to the next agent, and nobody is benched for it", async () => {
  const who = [], a = agent("a"), b = agent("b"); await runTasks([a, b], [{ key: "t", kind: "verify", allowed: ["a", "b"], run: async (x) => { who.push(x.name); if (who.length === 1) throw new AskNext("again"); } }], 1, () => {});
  assert.deepEqual(who, ["a", "b"]); assert.equal(a.fails, 0);
});
test("rewording keeps numbers and code-like names, and asks again for questions that got nothing", async () => {
  assert.deepEqual(requiredTerms("What does -g do in ASCSUtility when max_rows is 500 and hideValues is on?").sort(), ["-g", "500", "ASCSUtility", "hideValues", "max_rows"].sort());
  let n = 0; const r = await reword(async (_s, u) => (n++ ? '{"q1":["which port is used, 8080 or not","is it port 8080 there"]}' : '{"q0":["where do I put the file","what is the place for that file"],"q1":["which port is used 80800"]}'), ["Where does the file go?", "Is the port 8080?"], 2);
  assert.equal(n, 2); assert.deepEqual(r.map((g) => g.variants.length), [2, 2]);
});
test("what every message must say is repeated at the end of the request", async () => {
  const { writePrompt } = await import("../dist/dataset/questions.js"); assert.match(writePrompt([{ id: "a", text: "x" }], { per: 2, note: "say please" }).user.trim(), /say please$/);
});
test("an item that got nothing is reported, never silently skipped", async () => {
  const lines = []; const r = await writeQuestions(async () => '{"a":["tell me about the first thing","what is the first thing about"]}', [{ id: "a", text: "x" }, { id: "b", text: "y" }], { per: 2, min: 2, rounds: 1, log: (s) => lines.push(s) });
  assert.deepEqual(r.short, ["b"]); assert.match(lines.at(-1), /1 of 2 items .*: b$/);
});
test("a question whose details cannot be rebuilt is dropped, one that gives the answer away never gets that far", async () => {
  const { rebuildCheck } = await import("../dist/dataset/questions.js");
  const items = [{ id: "a", question: "drop file week12 of Plan", expect: { file: "week12", model: "Plan" } }, { id: "b", question: "drop the file of Plan", expect: { file: "week12", model: "Plan" } }, { id: "c", question: "host and port?", data: "<h>x1</h><p>12345</p>", expect: { answer: ["x1", "12345"] } }];
  const r = await rebuildCheck([async () => "no", async () => '{"1":{"file":"Week12","model":"Plan"},"2":{"file":"unclear","model":"Plan"},"3":{"answer":"Host x1, port 12345."}}'], items, 1);
  assert.deepEqual(r.keep.map((x) => x.id), ["a", "c"]); assert.match(r.drop[0].wrong[0], /^file/); assert.equal(r.checker, 1);
  const s = sortReply('{"a":["is the port 12345 here","which port does it use"]}', [{ id: "a", text: "ask for the port", mustNot: ["12345"] }], { per: 2 }); assert.equal(s.keep.length, 1); assert.equal(s.why["it gave the answer away"], 1);
});
test("instructions and list marks never leak into questions", async () => {
  const { writePrompt } = await import("../dist/dataset/questions.js"); assert.ok(!writePrompt([{ id: "a", text: "x", must: ["p", "q"], mustNot: ["z"] }], { per: 2 }).user.includes(" | "));
  const r = sortReply('{"a":["clean the db Ops Source | LOGI now","tell me the model without using the explicit values","which model is it, not counting drafts","show the reply as described above"]}', [{ id: "a", text: "x" }], { per: 4 });
  assert.deepEqual(r.keep.map((x) => x.question), ["which model is it, not counting drafts"]);
});
