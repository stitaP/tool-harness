#!/usr/bin/env node
// Swarm live view: shows a stitaP agent swarm building an app, from the swarm timeline (<project>/.stitap/swarm.jsonl).
//   node media/swarm/view.mjs <project> [--port 4790]                 live: follows the file as the swarm writes it
//   node media/swarm/view.mjs <project> --replay 120 [--port 4790]    replay: plays the timeline 120x faster (long gaps cut)
// Open http://127.0.0.1:4790/ (the video recorder in record.mjs drives it). No API keys or secrets are ever in the timeline.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const project = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a)) ?? process.cwd();
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(flag("port", 4790));
const replay = Number(flag("replay", 0));
const maxGapS = Number(flag("max-gap", 20));     // replay: no pause longer than this many (sped-up) seconds... in real seconds of timeline
const file = join(project, ".stitap", "swarm.jsonl");
const pagePath = join(dirname(fileURLToPath(import.meta.url)), "../../agent/ui/swarm.html");   // the same page the harness serves at /swarm

const clients = new Set();
const send = (ev) => { const line = `data: ${JSON.stringify(ev)}\n\n`; for (const r of clients) r.write(line); };
const history = [];

function readAll() { return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []; }

if (!replay) {
  // live: send what is there, then follow new lines
  let pos = 0;
  const pump = () => {
    if (!existsSync(file)) return;
    const size = statSync(file).size; if (size <= pos) return;
    const fd = openSync(file, "r"); const buf = Buffer.alloc(size - pos); readSync(fd, buf, 0, buf.length, pos); closeSync(fd);
    const text = buf.toString("utf8"); const lastNl = text.lastIndexOf("\n"); if (lastNl < 0) return;
    pos += Buffer.byteLength(text.slice(0, lastNl + 1));
    for (const l of text.slice(0, lastNl).split("\n")) { try { const ev = JSON.parse(l); history.push(ev); send(ev); } catch { /* partial */ } }
  };
  pump(); setInterval(pump, 700);
} else {
  // replay: wait for the first viewer, then play the whole timeline with time compressed
  const all = readAll();
  let started = false;
  globalThis.__startReplay = async () => {
    if (started) return; started = true;
    let prev = all.length ? Date.parse(all[0].at) : 0;
    for (const ev of all) {
      const t = Date.parse(ev.at); const gap = Math.min(Math.max(0, t - prev), maxGapS * 1000) / replay; prev = t;
      if (gap > 4) await new Promise((r) => setTimeout(r, gap));
      ev.replay = replay; history.push(ev); send(ev);
    }
    send({ type: "end", at: new Date().toISOString() });
  };
}

createServer((req, res) => {
  if (req.url === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    for (const ev of history) res.write(`data: ${JSON.stringify(ev)}\n\n`);
    clients.add(res); req.on("close", () => clients.delete(res));
    if (replay) setTimeout(() => globalThis.__startReplay?.(), Number(flag("delay", 2500)));
    return;
  }
  if (req.url === "/" || req.url?.startsWith("/?")) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(readFileSync(pagePath, "utf8")); return; }
  res.writeHead(404); res.end();
}).listen(port, "127.0.0.1", () => console.log(`swarm view on http://127.0.0.1:${port}/ (${replay ? `replay ${replay}x` : "live"}) from ${file}`));
