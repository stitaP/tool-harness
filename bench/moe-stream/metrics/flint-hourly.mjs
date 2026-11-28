#!/usr/bin/env node
// Hourly Flint serving metrics from the llama-server log: prompt tokens read, tokens generated, speeds, expert-cache hit
// rate and stall, per wall-clock hour. Log times are "minutes.seconds.ms.us" since the server started; the start comes from
// the running llama-server's process start. Hours already saved are kept, so a Flint restart (new log) loses nothing.
// Usage: node flint-hourly.mjs [--log path] [--out path]   prints the JSON rows it saved
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
const HOME = process.env.HOME;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const LOG = arg("--log", `${HOME}/Documents/AgenticAI/cookie-company/flint-server.log`);
const OUT = arg("--out", `${HOME}/Documents/GitHub/tool-harness/bench/moe-stream/results/flint-hourly.json`);

function serverStart() {
  const ps = execFileSync("ps", ["-axo", "pid=,lstart=,command="], { encoding: "utf8" }).split("\n").find((l) => /llama-server .*flint/i.test(l));
  if (!ps) return null;
  const m = ps.trim().match(/^\d+\s+(\w{3} \w{3}\s+\d+ \d\d:\d\d:\d\d \d{4})/);
  return m ? new Date(m[1]).getTime() : null;
}
const start = serverStart();
const saved = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { hours: {} };
if (start && existsSync(LOG)) {
  const tasks = new Map();
  const off = (t) => { const [m, s, ms] = t.split("."); return (+m * 60 + +s) * 1000 + +ms; };
  for (const line of readFileSync(LOG, "utf8").split("\n")) {
    const m = line.match(/^(\d+\.\d\d\.\d{3})\.\d{3} I slot print_timing: id\s+\d+ \| task (\d+) \|\s+(.*)$/);
    if (!m) continue;
    const [, t, task, rest] = m; const r = tasks.get(task) ?? { at: start + off(t) }; tasks.set(task, r); r.at = start + off(t);
    let x;
    if ((x = rest.match(/^prompt eval time =\s+([\d.]+) ms \/\s+(\d+) tokens/))) { r.pms = +x[1]; r.ptok = +x[2]; }
    else if ((x = rest.match(/^eval time =\s+([\d.]+) ms \/\s+(\d+) tokens/))) { r.dms = +x[1]; r.dtok = +x[2]; }
    else if ((x = rest.match(/moe stream: \d+ layers x (\d+) slots, .*hit rate ([\d.]+)%, .*stall ([\d.]+) ms\/decode token/))) { r.slots = +x[1]; r.hit = +x[2]; r.stall = +x[3]; }
  }
  const hours = {};
  for (const r of tasks.values()) {
    if (r.dtok == null && r.ptok == null) continue;
    const d = new Date(r.at); d.setMinutes(0, 0, 0); const k = d.toISOString();
    const h = hours[k] ??= { hour: k, requests: 0, prompt_tokens: 0, prompt_ms: 0, gen_tokens: 0, gen_ms: 0, hit_w: 0, stall_w: 0, w: 0, slots_min: 999 };
    h.requests++; h.prompt_tokens += r.ptok ?? 0; h.prompt_ms += r.pms ?? 0; h.gen_tokens += r.dtok ?? 0; h.gen_ms += r.dms ?? 0;
    if (r.hit != null && r.dtok) { h.hit_w += r.hit * r.dtok; h.stall_w += r.stall * r.dtok; h.w += r.dtok; h.slots_min = Math.min(h.slots_min, r.slots); }
  }
  for (const h of Object.values(hours)) {
    const row = { hour: h.hour, requests: h.requests, prompt_tokens: h.prompt_tokens, gen_tokens: h.gen_tokens,
      busy_min: +((h.prompt_ms + h.gen_ms) / 60000).toFixed(1),
      prompt_tps: h.prompt_ms ? +(h.prompt_tokens / h.prompt_ms * 1000).toFixed(2) : null,
      gen_tps: h.gen_ms ? +(h.gen_tokens / h.gen_ms * 1000).toFixed(2) : null,
      hit_rate: h.w ? +(h.hit_w / h.w).toFixed(1) : null, stall_ms: h.w ? +(h.stall_w / h.w).toFixed(1) : null,
      slots: h.slots_min === 999 ? null : h.slots_min, server_start: new Date(start).toISOString() };
    const old = saved.hours[h.hour];
    // same server: replace with the fuller count; another server in the same hour: add to it
    saved.hours[h.hour] = !old || old.server_start === row.server_start ? row : { ...row, requests: old.requests + row.requests, prompt_tokens: old.prompt_tokens + row.prompt_tokens, gen_tokens: old.gen_tokens + row.gen_tokens, busy_min: +(old.busy_min + row.busy_min).toFixed(1) };
  }
}
saved.updated = new Date().toISOString(); saved.flint_running = !!start;
mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(saved, null, 1));
console.log(JSON.stringify({ updated: saved.updated, flint_running: saved.flint_running, rows: Object.values(saved.hours).sort((a, b) => a.hour.localeCompare(b.hour)) }));
