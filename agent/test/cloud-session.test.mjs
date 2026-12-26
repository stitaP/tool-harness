import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { dist, setup } from "./helpers.mjs";

const { joinSessions, repoName, writeSetup } = await import(dist("cloud/github.js"));
const issue = (number, o = {}) => ({ number, title: `Task ${number}`, state: "OPEN", url: `https://github.com/o/r/issues/${number}`, updatedAt: "2026-12-26", ...o });

test("a session's state comes from its issue, pull request and latest run", () => {
  const run = (n, status, conclusion, createdAt = "1") => ({ displayTitle: `BuildBanyan #${n}`, status, conclusion, createdAt, url: `https://github.com/o/r/actions/runs/${n}` });
  const s = joinSessions([issue(1), issue(2), issue(3), issue(4), issue(5), issue(6, { state: "CLOSED" })], [{ headRefName: "buildbanyan/issue-3", number: 30, state: "OPEN", url: "https://x/30" }, { headRefName: "buildbanyan/issue-4", number: 40, state: "MERGED", url: "https://x/40" }],
    [run(2, "in_progress", ""), run(3, "completed", "success"), run(5, "completed", "failure"), run(5, "completed", "skipped", "2")]);
  assert.deepEqual(s.map((x) => x.state), ["waiting", "working", "ready", "merged", "failed", "closed"]);
  assert.equal(joinSessions([issue(3)], [{ headRefName: "buildbanyan/issue-3", number: 30, state: "OPEN" }], [run(30, "queued", "")])[0].state, "working", "a reply on the pull request counts");
  assert.equal(repoName("https://github.com/o/r.git"), "o/r"); for (const bad of ["", "o", "-R/x", "o/r/x", "o r/x"]) assert.throws(() => repoName(bad));
});

test("setup adds a cloud session without replacing the project's own, and never a key", () => {
  const dir = mkdtempSync(join(tmpdir(), "cloud-")); execFileSync("git", ["init", "-q", dir]); const url = "https://openrouter.ai/api/v1";
  const a = writeSetup(dir, url, "m"); assert.equal(a.second, false); const j = JSON.parse(readFileSync(join(dir, ".devcontainer/devcontainer.json"), "utf8"));
  assert.equal(j.containerEnv.BUILDBANYAN_MODEL, "m"); assert.ok(j.secrets.BUILDBANYAN_KEY); assert.equal(j.containerEnv.BUILDBANYAN_KEY, undefined); assert.equal(writeSetup(dir, url, "m2").second, false, "its own file is updated");
  writeFileSync(join(dir, ".devcontainer/devcontainer.json"), '{"name":"theirs"}'); assert.equal(writeSetup(dir, url, "m").second, true); assert.equal(readFileSync(join(dir, ".devcontainer/devcontainer.json"), "utf8"), '{"name":"theirs"}'); assert.ok(existsSync(join(dir, ".devcontainer/buildbanyan/devcontainer.json")));
  assert.throws(() => writeSetup(dir, "http://localhost:1/v1", "m"), /cannot reach it/);
});

test("the cloud start script opens the app on the repository and keeps the key out of commands", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "space-")), home = join(dir, "home"), port = 17000 + Math.floor(Math.random() * 2000), script = fileURLToPath(new URL("../scripts/cloud-start.mjs", import.meta.url));
  const go = () => new Promise((ok) => { const p = spawn(process.execPath, [script], { cwd: dir, env: { ...process.env, STITAP_ROOT: home, BB_PORT: String(port), BUILDBANYAN_KEY: "k-test-1", CODESPACE_NAME: "happy-tree-1", GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "app.github.dev", BUILDBANYAN_URL: "https://example.test/v1", BUILDBANYAN_MODEL: "m" } }); let out = ""; p.stdout.on("data", (d) => out += d); p.stderr.on("data", (d) => out += d); p.on("close", (code) => ok({ code, out })); });
  const r = await go(); after(() => { try { process.kill(Number(execFileSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" }))); } catch { /* stopped */ } });
  assert.equal(r.code, 0, r.out); assert.match(readFileSync(join(home, ".env"), "utf8"), /k-test-1/); assert.doesNotMatch(r.out + readFileSync(join(home, "config.yaml"), "utf8"), /k-test-1/); const ask = (host) => new Promise((ok) => get({ host: "127.0.0.1", port, path: "/api/health", headers: { host } }, (x) => { x.resume(); ok(x.statusCode); }));
  assert.equal(await ask(`happy-tree-1-${port}.app.github.dev`), 200); assert.equal(await ask(`other-${port}.app.github.dev`), 403); assert.match((await go()).out, /already running/);
});

test("the app starts, lists and replies to cloud sessions through gh", { skip: process.platform === "win32" }, async () => {
  const bin = mkdtempSync(join(tmpdir(), "gh-")), log = join(bin, "log"); mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node\nconst fs=require("fs"),a=process.argv.slice(2),i=a.includes("--body-file")?fs.readFileSync(0,"utf8"):"";fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({a,i})+"\\n");const k=a[0]+" "+a[1];console.log(k==="issue list"?${JSON.stringify(JSON.stringify([issue(7)]))}:k.endsWith("list")?"[]":k==="issue create"?"https://github.com/o/r/issues/8":"ok")`); chmodSync(join(bin, "gh"), 0o755);
  const path = process.env.PATH; process.env.PATH = `${bin}:${path}`; const t = await setup();
  try {
    const { workshopApi } = await import(dist("server/workshop.js")), api = (m, q, b) => workshopApi(t.rt, "cloud", m, new URLSearchParams(q), async () => b);
    const [c, s] = await api("GET", { repo: "o/r" }); assert.equal(c, 200, JSON.stringify(s)); assert.equal(s.ready, true); assert.equal(s.open, "https://codespaces.new/o/r"); assert.equal(s.sessions[0].state, "waiting");
    assert.equal((await api("POST", {}, { repo: "o/r", text: "Add a menu; $(rm x)\nwith prices" }))[0], 200); assert.equal((await api("POST", {}, { repo: "o/r", number: 7, text: "bigger" }))[0], 200); assert.equal((await api("POST", {}, { repo: "--web", text: "x" }))[0], 400);
    const said = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)); const made = said.find((x) => x.a[1] === "create"); assert.ok(made.a.includes("Add a menu; $(rm x)")); assert.ok(made.a.includes("buildbanyan")); assert.equal(said.at(-1).i, "/build bigger");
  } finally { process.env.PATH = path; await t.close(); }
});
