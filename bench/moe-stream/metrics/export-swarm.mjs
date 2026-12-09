#!/usr/bin/env node
// Writes swarm-projects.json for the dashboard: one row per story card on each swarm board.
import { writeFileSync } from "node:fs";
const H = `${process.env.HOME}/Documents/GitHub/tool-harness`;
const { Runtime } = await import(`${H}/agent/dist/runtime/runtime.js`);
const rt = await Runtime.create({ profile: "swarm", cwd: `${process.env.HOME}/Documents/AgenticAI/swarm-apps` });
const K = rt.kanban;
const boards = K.boards.list({ archived: "all" });
const rows = [];
for (const b of boards) {
  const cards = K.list(undefined, b.id) ?? [];
  // Story cards only: MF cards are feature groups that stay "running" while their stories are built.
  for (const c of cards) if (/^US/.test(c.key ?? "")) rows.push({ project: b.name ?? b.id, key: c.key, title: c.title, status: c.status, agent: c.assignee ?? null });
}
// Apps the swarm build will reach later have no board yet: one placeholder row each.
const queued = ["portalforge", "quilldeck", "framecast", "bazaarkart", "haulport", "harvestsky", "sourcemind", "clearseek", "circlenest", "meshtalk", "gridsight"];
for (const q of queued) if (!rows.some((r) => r.project === q)) rows.push({ project: q, key: "", title: "", status: "not_started", agent: null });
writeFileSync(`${H}/bench/moe-stream/results/swarm-projects.json`, JSON.stringify(rows));
const by = {};
for (const r of rows) { const p = by[r.project] ??= {}; p[r.status] = (p[r.status] ?? 0) + 1; }
console.log(JSON.stringify(by, null, 0));
process.exit(0);
