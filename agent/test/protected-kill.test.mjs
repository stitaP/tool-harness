import { test } from "node:test";
import assert from "node:assert/strict";
import { protectedKill } from "../dist/tools/terminal.js";

const fake = (rows) => (pids) => rows.filter((r) => pids.includes(r.pid));
const rows = [
  { pid: process.pid, ppid: 1, cmd: "node test" },
  { pid: 79724, ppid: 1, cmd: "node /x/agent/bin/harness.mjs -p swarm kanban swarm build portalforge" },
  { pid: 4242, ppid: 1, cmd: "node server.mjs --port 4701" },
  { pid: 5555, ppid: 1, cmd: "/Applications/Claude.app/Contents/MacOS/Claude" },
];

test("protected kill: the harness running the agent, another harness and the Claude app are refused", () => {
  assert.match(protectedKill("kill -9 26863 74789 79724 2>/dev/null; sleep 3", fake(rows)), /BLOCKED: 79724/);
  assert.match(protectedKill(`kill ${process.pid}`, fake(rows)), /runs you/);
  assert.match(protectedKill("sleep 1 && kill -TERM 5555", fake(rows)), /BLOCKED/);
  assert.match(protectedKill("pgrep -f node | xargs kill -9", fake(rows)), /BLOCKED/);
});

test("protected kill: the agent's own server and port kills pass", () => {
  assert.equal(protectedKill("kill -9 4242", fake(rows)), null);
  assert.equal(protectedKill("lsof -ti:4701 | xargs kill -9", fake(rows)), null);
  assert.equal(protectedKill("echo kill me; ls", fake(rows)), null);
});
