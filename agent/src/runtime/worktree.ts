/**
 * Git worktrees: a separate checkout of the same repository on its own branch, so a chat, a subagent or a kanban
 * worker can change files without touching the main checkout (or each other). They live in
 * `<repo>/.stitap-worktrees/<name>`, which is added to the repo's .git/info/exclude.
 */
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export interface Worktree { name: string; path: string; branch: string; base: string; root: string; cwd: string }

function git(args: string[], cwd: string, timeoutMs = 60_000): Promise<{ code: number; out: string }> {
  return new Promise((res) => execFile("git", args, { cwd, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err: any, stdout, stderr) => {
    res({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: `${stdout ?? ""}${stderr ?? ""}`.trim() });
  }));
}

export const safeName = (n: string) => n.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || `wt-${Date.now().toString(36)}`;

/** The main checkout's top folder for a path inside a repo (also from inside a worktree), or null outside git. */
export async function repoRoot(cwd: string): Promise<string | null> {
  const common = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd);
  if (common.code !== 0 || !common.out) return null;
  const top = await git(["rev-parse", "--show-toplevel"], cwd);
  if (top.code !== 0) return null;
  // the common dir of a normal repo is <root>/.git
  const c = common.out.split("\n")[0];
  return c.endsWith("/.git") ? c.slice(0, -5) : top.out.split("\n")[0];
}

/**
 * Create (or reuse) a worktree named `name` on branch `<prefix><name>` from the current HEAD of `cwd`'s repo.
 * `cwd` inside the worktree is the same sub-folder as `cwd` inside the main checkout.
 */
export async function createWorktree(cwd: string, name: string, prefix = "stitap/"): Promise<Worktree> {
  const root = await repoRoot(cwd);
  if (!root) throw new Error(`${cwd} is not inside a git repository`);
  const top = (await git(["rev-parse", "--show-toplevel"], cwd)).out.split("\n")[0];
  // git reports real paths (macOS: /var → /private/var), so compare against the real path of cwd
  const sub = relative(top, realpathSync(resolve(cwd)));
  const n = safeName(name);
  const branch = `${prefix}${n}`;
  const path = join(root, ".stitap-worktrees", n);
  const base = (await git(["rev-parse", "--abbrev-ref", "HEAD"], cwd)).out || "HEAD";
  if ((await git(["rev-parse", "--verify", "HEAD"], cwd)).code !== 0) throw new Error("the repository has no commits yet; commit once before creating a worktree");
  excludeDir(root);
  if (!existsSync(path)) {
    mkdirSync(join(root, ".stitap-worktrees"), { recursive: true });
    const exists = (await git(["rev-parse", "--verify", `refs/heads/${branch}`], root)).code === 0;
    const r = await git(exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"], top);
    if (r.code !== 0) throw new Error(`git worktree add failed: ${r.out}`);
  }
  await catchUp(path, branch, base, root);
  return { name: n, path, branch, base, root, cwd: sub ? join(path, sub) : path };
}

/**
 * A reused worktree (a retried card) must see what its base gained since it was cut: provided tests, cards merged in the
 * meantime. pixel4a-lab (2026-11-29): a retry ran in a worktree from before the provided tests were committed, could not
 * find its own check, could not write it (protected), and looped until blocked. Merge the base in when the worktree is
 * clean; on a conflict abort and leave it as it was.
 */
async function catchUp(path: string, branch: string, base: string, root: string): Promise<void> {
  if (!base || base === "HEAD" || base === branch) return;
  const behind = Number((await git(["rev-list", "--count", `${branch}..${base}`], root)).out.trim() || "0");
  if (!(behind > 0)) return;
  if ((await git(["status", "--porcelain"], path)).out.trim()) return;
  const m = await git(["-c", "user.name=stitaP", "-c", "user.email=harness@example.invalid", "-c", "core.hooksPath=/dev/null", "merge", "--no-edit", "-q", base], path);
  if (m.code !== 0) await git(["merge", "--abort"], path);
}

function excludeDir(root: string): void {
  try {
    const f = join(root, ".git", "info", "exclude");
    const cur = existsSync(f) ? readFileSync(f, "utf8") : "";
    if (!cur.split("\n").includes("/.stitap-worktrees/")) { mkdirSync(join(root, ".git", "info"), { recursive: true }); appendFileSync(f, `${cur && !cur.endsWith("\n") ? "\n" : ""}/.stitap-worktrees/\n`); }
  } catch { /* not a plain .git folder: harmless, the folder just shows as untracked */ }
}

export async function listWorktrees(cwd: string): Promise<{ path: string; branch: string }[]> {
  const r = await git(["worktree", "list", "--porcelain"], cwd);
  if (r.code !== 0) return [];
  const out: { path: string; branch: string }[] = [];
  let cur: { path: string; branch: string } | null = null;
  for (const l of r.out.split("\n")) {
    if (l.startsWith("worktree ")) { cur = { path: l.slice(9), branch: "" }; out.push(cur); }
    else if (l.startsWith("branch ") && cur) cur.branch = l.slice(7).replace(/^refs\/heads\//, "");
  }
  return out.filter((w) => w.path.includes("/.stitap-worktrees/"));
}

/** Uncommitted changes in a worktree (porcelain lines), and commits it has that `base` does not. */
export async function worktreeChanges(w: Pick<Worktree, "path" | "base" | "branch">): Promise<{ dirty: string[]; ahead: number }> {
  const st = await git(["status", "--porcelain"], w.path);
  const ahead = await git(["rev-list", "--count", `${w.base}..${w.branch}`], w.path);
  return { dirty: st.code === 0 ? st.out.split("\n").filter(Boolean) : [], ahead: Number(ahead.out) || 0 };
}

/** Commit everything in the worktree (if anything changed). */
export async function commitAll(path: string, message: string): Promise<boolean> {
  if (!(await git(["status", "--porcelain"], path)).out) return false;
  await git(["add", "-A"], path);
  const r = await git(["commit", "-q", "-m", message], path);
  if (r.code !== 0) throw new Error(`commit failed: ${r.out}`);
  return true;
}

/** Merge the worktree's branch into the branch checked out in the main folder. Aborts and throws on a conflict. */
const mergeTurn = new Map<string, Promise<unknown>>();
/** Merges into one checkout take turns. Two cards that finished in the same second merged at once: git refused the second
 *  ("MERGE_HEAD exists"), and its `merge --abort` could cancel the first one's merge as well (playground, 2026-12-26). */
export function mergeWorktree(w: Pick<Worktree, "root" | "branch">, message?: string): Promise<string> {
  const mine = (mergeTurn.get(w.root) ?? Promise.resolve()).catch(() => undefined).then(() => mergeNow(w, message));
  mergeTurn.set(w.root, mine);
  void mine.catch(() => undefined).then(() => { if (mergeTurn.get(w.root) === mine) mergeTurn.delete(w.root); });
  return mine;
}
async function mergeNow(w: Pick<Worktree, "root" | "branch">, message?: string): Promise<string> {
  let r = await git(["-c", "core.hooksPath=/dev/null", "merge", "--no-ff", "--no-edit", ...(message ? ["-m", message] : []), w.branch], w.root, 120_000);
  // untracked files in the main checkout that the branch adds (work left there before worktrees were in use, GridSight
  // 2026-11-28): move them to .stitap/merge-backup/<time>/ (kept, not deleted) and merge again
  const blocked = r.code !== 0 && /untracked working tree files would be overwritten/.test(r.out)
    ? [...r.out.split(/would be overwritten by merge:/)[1]?.split(/Please move or remove/)[0]?.matchAll(/^\s+(\S.*)$/gm) ?? []].map((m) => m[1].trim()).filter(Boolean) : [];
  if (blocked.length) {
    await git(["merge", "--abort"], w.root);
    const dir = join(w.root, ".stitap", "merge-backup", new Date().toISOString().replace(/[:.]/g, "-"));
    for (const f of blocked) { const to = join(dir, f); mkdirSync(dirname(to), { recursive: true }); try { renameSync(join(w.root, f), to); } catch { /* left in place */ } }
    r = await git(["-c", "core.hooksPath=/dev/null", "merge", "--no-ff", "--no-edit", ...(message ? ["-m", message] : []), w.branch], w.root, 120_000);
    if (r.code === 0) return `${r.out}\n(moved ${blocked.length} untracked file(s) that were in the way to ${dir})`;
  }
  // the harness's own merge commit is not a card's commit: a project commit-msg hook that wants the ACTIVE card's key
  // rejected "US0024: merge kanban/US0024" while US0026 ran, and the board read that as a conflict (GridSight, 2026-12-07)
  // the only conflicts are SQLite files the app and its tests rewrite, committed on both sides (GridSight
  // data/gridsight.db, US00210, 2026-12-07): keep main's copy (runtime state, not the card's work) and finish the merge
  if (r.code !== 0) {
    const un = await git(["diff", "--name-only", "--diff-filter=U"], w.root);
    const files = un.out.split("\n").map((f) => f.trim()).filter(Boolean);
    if (files.length && files.every((f) => /\.(db|sqlite3?|db-wal|db-shm|db-journal|sqlite-wal|sqlite-shm)$/.test(f))) {
      await git(["checkout", "--ours", "--", ...files], w.root);
      await git(["add", "--", ...files], w.root);
      const c = await git(["-c", "core.hooksPath=/dev/null", "commit", "--no-edit"], w.root);
      if (c.code === 0) return `${r.out}\n(kept main's copy of runtime data: ${files.join(", ")})`;
    }
  }
  if (r.code !== 0) {
    await git(["merge", "--abort"], w.root);
    throw new Error(`merging ${w.branch} failed (the merge was aborted, nothing changed): ${r.out.slice(0, 600)}`);
  }
  return r.out;
}

/** Remove the worktree folder; also delete its branch when `deleteBranch` (only if merged, unless `force`). */
export async function removeWorktree(w: Pick<Worktree, "root" | "path" | "branch">, opts: { deleteBranch?: boolean; force?: boolean } = {}): Promise<void> {
  const r = await git(["worktree", "remove", ...(opts.force ? ["--force"] : []), w.path], w.root);
  if (r.code !== 0 && existsSync(w.path)) throw new Error(`git worktree remove failed: ${r.out}`);
  await git(["worktree", "prune"], w.root);
  if (opts.deleteBranch) await git(["branch", opts.force ? "-D" : "-d", w.branch], w.root);
}
