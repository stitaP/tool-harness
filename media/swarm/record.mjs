#!/usr/bin/env node
// Records a narrated video of a stitaP agent swarm building an app, from its swarm timeline (<project>/.stitap/swarm.jsonl).
//   node media/swarm/record.mjs <project> [--speed 120] [--id gridsight-swarm] [--out media/swarm/out] [--app "GridSight"]
//   VERTICAL=1 node media/swarm/record.mjs …     9:16 reel for LinkedIn / phone
// The replay compresses hours into minutes; the narration reads the real numbers from the timeline.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { record, VERTICAL } from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const project = resolve(args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--")) ?? ".");
const speed = Number(flag("speed", 120));
const app = flag("app", project.split("/").pop());
const id = flag("id", `${project.split("/").pop()}-swarm`);
const out = resolve(flag("out", join(here, "out")));
const port = 4720 + Math.floor(Math.random() * 60);

const evs = readFileSync(join(project, ".stitap", "swarm.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const t = (e) => Date.parse(e.at);
const agents = [...new Set(evs.filter((e) => e.type === "probe" && e.healthy).map((e) => e.agent))];
const board = evs.filter((e) => e.type === "board").pop();
const done = evs.filter((e) => e.type === "done").length, tools = evs.filter((e) => e.type === "tool").length;
const files = new Set(evs.filter((e) => e.type === "tool" && /write|patch|edit/.test(e.tool)).map((e) => e.what)).size;
const hours = (t(evs.at(-1)) - t(evs[0])) / 3.6e6;
let peak = 0, run = 0; for (const e of evs) { if (e.type === "start") peak = Math.max(peak, ++run); if (e.type === "done" || e.type === "failed") run = Math.max(0, run - 1); }
// how long the replay itself takes (same gap rule as view.mjs: gaps above 20 s of timeline are cut to 20 s)
let replayS = 2.5; for (let i = 1; i < evs.length; i++) { const g = Math.min(Math.max(0, t(evs[i]) - t(evs[i - 1])), 20_000) / speed; if (g > 4) replayS += g / 1000; }
const say = (n) => (n === 1 ? "one" : String(n));

const viewer = spawn(process.execPath, [join(here, "view.mjs"), project, "--replay", String(speed), "--port", String(port), "--delay", "7600"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 900));
const sub = `${agents.length} AI models from different labs, one Manager, one kanban board, real tests on every card.`;
const url = `http://127.0.0.1:${port}/?intro=7000&title=${encodeURIComponent(`${agents.length} AI agents build<br>${app} at the same time`)}&sub=${encodeURIComponent(sub)}`;

const story = [
  { say: `This is the stitaP tool harness running a swarm of ${say(agents.length)} AI agents. Together they build ${app}.`, pad: 1.2 },
  { say: `Each agent is a different model on its own API key. A Manager reads every card on the board and hands it to the agent that is best at that kind of work: interfaces, back end, machine learning, tests or docs.` },
  { say: `Every agent works in its own git worktree, so ${say(peak)} cards can be built at the same moment without stepping on each other.` },
  { say: `The coloured lanes are the agents. Each card shows the file the agent is writing or the test it is running, live.` },
  { say: `A card only counts as done when its own tests pass and the tests of every finished card still pass. If a model keeps failing, the Manager benches it and moves its cards to another agent.` },
  { say: `This replay is sped up ${speed} times.` },
];
const tail = { say: `In ${hours >= 1 ? `${hours.toFixed(1)} hours` : `${Math.round(hours * 60)} minutes`}, the swarm finished ${done} cards, made ${tools.toLocaleString("en")} tool calls and wrote ${files} files. stitaP: build in hours, not days.`, pad: 3 };
// spread the narration over the replay, then the closing numbers
const spoken = story.reduce((n, s) => n + s.say.split(" ").length / 2.8 + (s.pad ?? 0.6) + 0.3, 0);
const gap = Math.max(0, (replayS - spoken) / story.length);
const steps = [...story.map((s, i) => ({ ...s, pad: (s.pad ?? 0.6) + (i ? gap : gap + 5) })), tail];

try {
  const r = await record({ id, url, steps, setup: (page) => page.addStyleTag({ content: "#tut-cursor,#tut-ring{display:none!important}" }) }, out);
  console.log(JSON.stringify({ ...r, agents, cards: board?.cards.length ?? 0, done, tools, files, hours: +hours.toFixed(2), vertical: VERTICAL }));
} finally { viewer.kill(); }
