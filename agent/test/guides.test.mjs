import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as G from "../dist/guides/workspace.js";

const guide = [
  "Contents",
  "Copyright ........................ 1",
  "Setup Steps ...................... 2",
  "Request API ...................... 3",
  "Query Functions .................. 4",
  "Configuration Parameters ......... 5",
  "Configuration Parameters ......... 6",
  "Copyright",
  "All rights reserved by the vendor, version 4.9.",
  "Setup Steps",
  "1. Click Start and navigate to the installer.",
  "2. Select the install folder and click Next to install the server.",
  "3. Click Finish to install and start the service now.",
  "Request API",
  "Send the <ascs:openModel> request with the modelName attribute to open a model in the server.",
  "",
  "The response carries the model attribute and a fault element when the request fails at the server.",
  "",
  "Inside the request you can also write an XQL query with <xql:TupleList> and the Order function syntax here.",
  "Query Functions",
  "The Order function syntax sorts a TupleList; the Top function expression ranks members with XQL syntax.",
  "Configuration Parameters",
  "MaxSessions When True limits sessions. Default value 10, need restart true, configuration parameter in wlserver.cfg.",
  "Configuration Parameters",
  "LogLevel When True logs more. Default value 2, need restart false, configuration parameter in wlserver.cfg.",
].join("\n");

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "guides-"));
  const src = join(dir, "guide.md"); writeFileSync(src, guide);
  const home = join(dir, "home");
  G.addWorkspace(home, join(dir, "ws"), src, "Test guide");
  return { dir, home, ws: join(dir, "ws"), src };
}

test("chapters come from the table of contents, repeated titles get their own names, leave-out rules apply", () => {
  const { ws } = workspace();
  const ch = G.chapters(G.load(ws));
  const titles = ch.map((c) => c.title);
  assert.ok(titles.includes("Configuration Parameters") && titles.includes("Configuration Parameters (2)"), titles.join("|"));
  assert.ok(ch.find((c) => c.title === "Copyright").leftOut);
  assert.equal(ch.find((c) => c.title === "Request API").kind, "api");
  assert.equal(ch.find((c) => c.title === "Query Functions").kind, "query");
  assert.equal(ch.find((c) => c.title === "Setup Steps").kind, "procedure");
});

test("propose groups chapters by kind of task and merges small sections", () => {
  const { ws } = workspace();
  const s = { ...G.load(ws), split: { ...G.load(ws).split, minFacts: 0 } };
  const p = G.propose(s);
  const kinds = p.sections.map((x) => x.kind).sort();
  assert.ok(kinds.includes("api") && kinds.includes("query"), kinds.join(","));
  const merged = G.propose(G.load(ws));   // default minimum of 40 facts: everything joins one section
  assert.equal(merged.sections.length, 1);
});

test("reorganize gives each paragraph one home: out-of-scope text moves to the section that claims it", () => {
  const { ws } = workspace();
  let s = G.load(ws); s.split.minFacts = 0; s = G.save(ws, s);
  const p = G.propose(s);
  s.sections = p.sections.map(({ facts, estFacts, words, why, registryGaps, ...x }) => x);
  const api = s.sections.find((x) => x.kind === "api"), q = s.sections.find((x) => x.kind === "query");
  api.scope.exclude = ["<xql:"]; q.scope.include = ["<xql:"];
  G.save(ws, s);
  const r = G.reorganize(ws, G.load(ws));
  assert.equal(r.moves.length, 1);
  assert.equal(r.moves[0].to, q.name);
  const qText = readFileSync(r.sections.find((x) => x.name === q.name).file, "utf8");
  const aText = readFileSync(r.sections.find((x) => x.name === api.name).file, "utf8");
  assert.ok(qText.includes("<xql:TupleList>") && !aText.includes("<xql:TupleList>"));
});

test("coverage counts rows per fact, scores tests by key facts and ignores variable values", async () => {
  const { dir, ws } = workspace();
  const reg = join(dir, "reg.json"); writeFileSync(reg, JSON.stringify([{ id: "f1", fact: "openModel opens a model", quote: "request with the modelName attribute to open a model" }, { id: "f2", fact: "fault element", quote: "a fault element when the request fails" }]));
  const train = join(dir, "train.jsonl");
  writeFileSync(train, [1, 2, 3].map((i) => JSON.stringify({ fact_ids: ["f1"], messages: [{ role: "user", content: "q" + i }, { role: "assistant", content: "Use openModel with namespace http://example.com/ascs/5.2" }] })).join("\n"));
  const tests = join(dir, "test.jsonl");
  writeFileSync(tests, [JSON.stringify({ id: "t1", fact_ids: ["f1"], question: "how?", key_facts: [["openModel"], ["http://other.com/ascs/4.9"]] }), JSON.stringify({ id: "t2", fact_ids: ["f2"], question: "fault?", key_facts: [["env:Detail"]] })].join("\n"));
  const s = G.load(ws); s.registry = reg;
  const sec = { name: "All", kind: "api", chapters: [], scope: { include: [], exclude: [] }, train: [train], tests: [tests], rounds: [] };
  const c = await G.coverage(s, sec);
  assert.equal(c.facts, 2); assert.equal(c.factsWithRows, 1); assert.equal(c.rows, 3);
  assert.equal(c.tests[0].n, 2);
  assert.equal(c.tests[0].pointsNotTaught, 1, "only the env:Detail point is missing; the version in the namespace is a variable");
});

test("scores are read from score_kf, lookup-job and flat rescore files", () => {
  const { dir } = workspace();
  const a = join(dir, "eval_scores.json"); writeFileSync(a, JSON.stringify({ finetuned: { all: { acc: 51.3, correct: 100, n: 195 } }, base: { all: { acc: 2.6, correct: 5, n: 195 } } }));
  const b = join(dir, "rescore.json"); writeFileSync(b, JSON.stringify({ original_trained: "42.1% (82/195)", api_only_trained: "42.4% (67/158)", api_only_base: "5.1% (8/158)" }));
  assert.equal(G.readScores("r", a).trained, "51.3% (100/195)");
  assert.equal(G.readScores("r", b).trained, "42.4% (67/158)");
  assert.equal(G.readScores("r", join(dir, "missing.json")).found, false);
});

test("settings reject invalid patterns and dataset jobs run as a dry run", () => {
  const { ws } = workspace();
  const s = G.load(ws);
  assert.throws(() => G.save(ws, { ...s, variables: [{ name: "bad", pattern: "([" }] }), /not a valid pattern/);
  s.split.minFacts = 0; s.sections = G.propose(s).sections.map(({ facts, estFacts, words, why, registryGaps, ...x }) => x); G.save(ws, s);
  assert.throws(() => G.createDatasets(ws, G.load(ws), { dryRun: true }), /Reorganize first/);
  G.reorganize(ws, G.load(ws));
  const jobs = G.createDatasets(ws, G.load(ws), { dryRun: true });
  assert.equal(jobs.length, G.load(ws).sections.length);
  assert.ok(jobs.every((j) => j.status === "dry-run" && j.command.includes("build-related")));
  assert.ok(!existsSync(jobs[0].log), "a dry run starts nothing");
});

test("an AI draft is checked: bad chapter numbers, duplicates, broken patterns and absent variables are caught", async () => {
  const D = await import("../dist/guides/draft.js");
  const { ws } = workspace();
  const s = G.load(ws); const titles = G.chapters(s).map((c) => c.title); const n = titles.length;
  const I = (t) => titles.indexOf(t); const api = I("Request API"), q = I("Query Functions"), cp = I("Copyright");
  const answer = {
    kinds: [{ kind: "api", label: "API", keywords: ["<ascs:", "(["] }, { kind: "query", label: "Queries", keywords: ["TupleList"] }],
    sections: [{ name: "APIs", kind: "api", chapters: [api, 99], exclude: ["<xql:"], why: "requests" }, { name: "Queries", kind: "query", chapters: [q, api], include: ["<xql:"], why: "query syntax" }],
    leftOutChapters: [{ chapter: cp, why: "copyright" }],
    variables: [{ name: "versions", pattern: "\\b\\d+\\.\\d+\\b" }, { name: "hosts", pattern: "nowhere\\.example" }],
    targetRowsPerFact: 60, testSize: 99999, maxLen: 768, epochs: 2,
  };
  const { settings, checks } = D.apply(s, answer, n, guide);
  assert.deepEqual(settings.sections.map((x) => x.name), ["APIs", "Queries"]);
  assert.deepEqual(settings.sections[1].chapters, ["Query Functions"], "chapter 2 stays with APIs only");
  assert.ok(checks.some((c) => c.includes("99 does not exist")));
  assert.ok(checks.some((c) => c.includes("both APIs and Queries") || c.includes("both Queries and APIs")));
  assert.ok(checks.some((c) => c.includes("invalid pattern")));
  assert.ok(checks.some((c) => c.includes('"hosts" matches nothing')));
  assert.ok(checks.some((c) => c.includes("test size 99999")) && settings.testSize === s.testSize);
  assert.equal(settings.targetRowsPerFact, 60);
  assert.ok(settings.split.leaveOut.includes("^Copyright$"));
  assert.ok(checks.some((c) => c.includes("no section and no reason")), "the configuration chapters were given no home");
  assert.ok(D.outline(s).text.includes(`[${api}] Request API`));
});

test("an AI draft may use chapter ranges, and a chapter given twice goes to the section whose kind matches its text", async () => {
  const D = await import("../dist/guides/draft.js");
  const { ws } = workspace();
  const s = G.load(ws); const ch = G.chapters(s); const titles = ch.map((c) => c.title); const I = (t) => titles.indexOf(t);
  const api = I("Request API"), q = I("Query Functions");
  const answer = {
    kinds: [{ kind: "api", keywords: ["<ascs:"] }, { kind: "query", keywords: ["TupleList"] }, { kind: "api", keywords: [] }],
    sections: [{ name: "Queries", kind: "query", chapters: [`${q}-${q}`, api] }, { name: "APIs", kind: "api", chapters: [`${api}-${api}`] }],
  };
  const { settings, checks } = D.apply(s, answer, titles.length, guide);
  assert.equal(settings.kinds.filter((k) => k.kind === "api").length, 1, "duplicate kinds merge into one");
  assert.ok(settings.kinds.some((k) => !k.keywords.length), "there is a fallback kind");
  assert.deepEqual(settings.sections.find((x) => x.name === "APIs").chapters, ["Request API"], "the API chapter goes to the api section, not the first one listed");
  assert.deepEqual(settings.sections.find((x) => x.name === "Queries").chapters, ["Query Functions"]);
  assert.ok(checks.some((c) => c.includes("kept in APIs")));
});
