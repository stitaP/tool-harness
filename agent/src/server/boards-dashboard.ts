/**
 * Boards dashboard: every kanban board of every profile on this machine, read-only, with the swarm's recent activity per
 * agent and the harness processes working on them. Served at /boards (page) and /api/boards/all (JSON).
 * Each profile keeps its own state.db, so a server started with one profile could not see another's boards
 * (2026-11-29: GridSight and pixel4a-lab on `swarm`, DineFlow on `flint`).
 */
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);

export interface AgentActivity { start: number; done: number; failed: number; cool: number; bench: number; last?: string }
export interface BoardRow {
  profile: string; id: string; name: string; project?: string; active: boolean; archived: boolean; draft: boolean;
  agents?: string[]; use_free_agents?: boolean;
  total: number; done: number; counts: Record<string, number>;
  running: { key?: string; title: string; assignee?: string }[];
  swarm?: { last?: string; agents: Record<string, AgentActivity>; done24: number; failed24: number };
  jobs: { pid: number; elapsed: string; command: string }[];
}
export interface Dashboard { at: string; boards: BoardRow[]; jobs: { pid: number; profile: string; elapsed: string; command: string }[] }

/** ~/.stitap whether `home` is it or one of its profiles. */
export function stitapRoot(home: string): string {
  return basename(dirname(home)) === "profiles" ? dirname(dirname(home)) : home;
}

function profiles(root: string): { name: string; db: string }[] {
  const out = [{ name: "default", db: join(root, "state.db") }];
  const pd = join(root, "profiles");
  if (existsSync(pd)) for (const n of readdirSync(pd)) out.push({ name: n, db: join(pd, n, "state.db") });
  return out.filter((p) => existsSync(p.db));
}

/** The last `bytes` of a file as lines (timelines grow large; the dashboard needs the recent part). */
function tailLines(file: string, bytes = 2_000_000): string[] {
  const size = statSync(file).size, from = Math.max(0, size - bytes), fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
    const lines = buf.toString("utf8").split("\n");
    if (from > 0) lines.shift();   // first line is cut
    return lines.filter(Boolean);
  } finally { closeSync(fd); }
}

function swarmActivity(project: string, sinceMs: number): BoardRow["swarm"] | undefined {
  const f = join(project, ".stitap", "swarm.jsonl");
  if (!existsSync(f)) return undefined;
  const agents: Record<string, AgentActivity> = {};
  let last: string | undefined, done24 = 0, failed24 = 0;
  for (const l of tailLines(f)) {
    let e: any; try { e = JSON.parse(l); } catch { continue; }
    last = e.at ?? last;
    if (!e.agent || Date.parse(e.at) < sinceMs) continue;
    const a = (agents[e.agent] ??= { start: 0, done: 0, failed: 0, cool: 0, bench: 0 });
    if (e.type in a) (a as any)[e.type]++;
    a.last = e.at;
    if (e.type === "done") done24++;
    if (e.type === "failed") failed24++;
  }
  return { last, agents, done24, failed24 };
}

/** Running harness processes: pid, elapsed time, profile and the command after the profile. */
export function harnessJobs(): Dashboard["jobs"] {
  let out = "";
  try { out = execFileSync("ps", ["-axo", "pid=,etime=,args="], { encoding: "utf8", maxBuffer: 8 << 20 }); } catch { return []; }
  const jobs: Dashboard["jobs"] = [];
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)\s+node\s+\S*harness\.mjs\s+(.*)$/.exec(line);
    if (!m) continue;
    const args = m[3];
    const prof = /(?:^|\s)(?:-p|--profile)\s+(\S+)/.exec(args)?.[1] ?? "default";
    jobs.push({ pid: Number(m[1]), elapsed: m[2], profile: prof, command: args.replace(/(?:^|\s)(?:-p|--profile)\s+\S+\s*/, " ").trim() });
  }
  return jobs;
}

export function allBoards(home: string, now = Date.now()): Dashboard {
  const { DatabaseSync } = req("node:sqlite");
  const jobs = harnessJobs();
  const boards: BoardRow[] = [];
  for (const p of profiles(stitapRoot(home))) {
    let db: any;
    try { db = new DatabaseSync(p.db, { readOnly: true }); } catch { continue; }
    try {
      const meta = (k: string) => { try { return db.prepare("select value from state_meta where key = ?").get(k)?.value; } catch { return undefined; } };
      let activeId = meta("kanban_active"); try { activeId = JSON.parse(activeId); } catch { /* plain */ }
      const rows = (kind: string) => { try { return db.prepare("select data from records where kind = ?").all(kind).map((r: any) => JSON.parse(r.data)); } catch { return []; } };
      const cards = rows("kanban");
      for (const b of rows("kanban_board")) {
        const mine = cards.filter((c: any) => c.board === b.id && c.type !== "epic");
        const counts: Record<string, number> = {};
        for (const c of mine) counts[c.status] = (counts[c.status] ?? 0) + 1;
        const nameRe = new RegExp(`\\b${String(b.name).replace(/\s*\(\d+\)$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        const project: string | undefined = b.project;
        boards.push({
          profile: p.name, id: b.id, name: b.name, project, active: b.id === activeId, archived: !!b.archived, draft: !!b.draft,
          agents: Array.isArray(b.agents) ? b.agents : [], use_free_agents: !!b.use_free_agents,
          total: mine.length, done: counts.done ?? 0, counts,
          running: mine.filter((c: any) => c.status === "running").map((c: any) => ({ key: c.key, title: c.title, assignee: c.assignee })),
          swarm: project ? swarmActivity(project, now - 24 * 3600_000) : undefined,
          // a job works this board when it names the board, or runs the profile's active board ("kanban run")
          jobs: jobs.filter((j) => j.profile === p.name && (nameRe.test(j.command) || (b.id === activeId && /kanban (run|swarm)(?!\s+build)/.test(j.command))))
            .map(({ pid, elapsed, command }) => ({ pid, elapsed, command })),
        });
      }
    } finally { try { db.close(); } catch { /* read-only */ } }
  }
  return { at: new Date(now).toISOString(), boards, jobs };
}
