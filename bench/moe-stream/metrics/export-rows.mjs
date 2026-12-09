#!/usr/bin/env node
// Writes the dashboard files: flint-hourly-rows.json (one row per hour, IST labels) and dineflow-board.json (card counts).
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const R = `${process.env.HOME}/Documents/GitHub/tool-harness/bench/moe-stream/results`;
const j = JSON.parse(readFileSync(`${R}/flint-hourly.json`, "utf8"));
const lab = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const rows = Object.values(j.hours).sort((a, b) => a.hour.localeCompare(b.hour)).map((h) => ({ hour: lab(h.hour), hour_utc: h.hour, requests: h.requests, prompt_tokens: h.prompt_tokens, gen_tokens: h.gen_tokens, busy_min: h.busy_min, gen_tps: h.gen_tps, prompt_tps: h.prompt_tps, hit_rate: h.hit_rate, stall_ms: h.stall_ms, slots: h.slots }));
for (const r of rows) r.model = "flint (local)";
// API models (the board moved to the NVIDIA API on 2026-11-26): token counts from the harness usage table, per hour
// flint profile = DineFlow board; swarm profile = the swarm apps build (2026-12-08: without it the chart stayed flat while the swarm ran)
const usage = ["flint", "swarm"].flatMap((p) => JSON.parse(execFileSync("sqlite3", ["-json", `${process.env.HOME}/.stitap/profiles/${p}/state.db`, "select model, input_tokens, output_tokens, cached_tokens, created_at from usage where model != 'flint'"], { encoding: "utf8", maxBuffer: 256 << 20 }) || "[]"));
const api = {};
for (const u of usage) {
  const d = new Date(u.created_at); d.setMinutes(0, 0, 0); const k = `${d.toISOString()}|${u.model}`;
  const h = api[k] ??= { hour: lab(d.toISOString()), hour_utc: d.toISOString(), model: u.model, requests: 0, prompt_tokens: 0, gen_tokens: 0, cached_tokens: 0 };
  h.requests++; h.prompt_tokens += u.input_tokens ?? 0; h.gen_tokens += u.output_tokens ?? 0; h.cached_tokens += u.cached_tokens ?? 0;
}
for (const h of Object.values(api)) rows.push({ ...h, row_key: `${h.hour_utc}|${h.model}`, busy_min: null, gen_tps: null, prompt_tps: null, hit_rate: null, stall_ms: null, slots: null });
for (const r of rows) r.row_key ??= `${r.hour_utc}|${r.model}`;
rows.sort((a, b) => a.hour_utc.localeCompare(b.hour_utc) || a.model.localeCompare(b.model));
writeFileSync(`${R}/flint-hourly-rows.json`, JSON.stringify(rows));
const list = execFileSync("node", [`${process.env.HOME}/Documents/GitHub/tool-harness/agent/bin/harness.mjs`, "-p", "flint", "kanban", "list"], { cwd: `${process.env.HOME}/Documents/AgenticAI/dineflow`, encoding: "utf8" });
const cards = list.split("\n").filter((l) => /^US04\d+ \[/.test(l)).map((l) => { const m = l.match(/^(\S+) \[(\w+)\](?: \(\w+\))?(?: @\S+)? p\d+ (.*?)(?: \(after .*\))?$/); if (!m) return null; return { key: m[1], status: m[2], title: m[3] }; }).filter(Boolean);
writeFileSync(`${R}/dineflow-board.json`, JSON.stringify(cards));
console.log(rows.length, "hours;", cards.length, "cards;", JSON.stringify(cards.reduce((a, c) => (a[c.status] = (a[c.status] ?? 0) + 1, a), {})));
// Swarm build boards (per-project story counts on the dashboard)
console.log(execFileSync("node", [`${process.env.HOME}/Documents/GitHub/tool-harness/bench/moe-stream/metrics/export-swarm.mjs`], { encoding: "utf8" }).trim());
