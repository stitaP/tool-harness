/** Cloud sessions: start and steer BuildBanyan on GitHub's machines from the app, through the user's own `gh` sign-in. */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resourcePath } from "../util/resources.js";

export const LABEL = "buildbanyan";
const REPO = /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/;
export function repoName(v: unknown): string {
  const s = String(v ?? "").trim().replace(/^(https:\/\/github\.com\/|git@github\.com:)/, "").replace(/(\.git)?\/?$/, "");
  if (!REPO.test(s)) throw new Error("Write the repository as owner/name"); return s;
}
const local = /\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0|10\.|192\.168\.)/;

export function gh(args: string[], input?: string): Promise<string> {
  return new Promise((ok, no) => {
    const p = spawn("gh", args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } }); let out = "", err = "";
    const t = setTimeout(() => p.kill(), 30_000);
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
    p.on("error", () => { clearTimeout(t); no(new Error("The GitHub command line tool is not installed. Get it at https://cli.github.com, then run: gh auth login")); });
    p.on("close", (c) => { clearTimeout(t); if (c === 0) ok(out.trim()); else no(new Error(/auth login|not logged/i.test(err) ? "Sign in to GitHub first. In a terminal, run: gh auth login" : err.trim().slice(0, 300) || "GitHub did not answer in time")); });
    p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
  });
}
const list = async (args: string[]): Promise<any[]> => JSON.parse(await gh(args) || "[]");

/** Write the two files a repository needs: builds from issues, and a cloud session that opens the app. */
export function writeSetup(dir: string, url: string, model: string): { files: string[]; second: boolean } {
  if (!existsSync(join(dir, ".git"))) throw new Error(`${dir} is not a git repository`);
  if (!url || local.test(url)) throw new Error(`${url || "The model"} is on your own computer, and GitHub's machines cannot reach it. Choose an online service: harness github setup --base-url https://openrouter.ai/api/v1 -m <model>`);
  const fill = (f: string) => readFileSync(resourcePath(`templates/${f}`), "utf8").replace("__URL__", () => JSON.stringify(url)).replace("__MODEL__", () => JSON.stringify(model));
  const main = join(dir, ".devcontainer", "devcontainer.json"), taken = existsSync(join(dir, ".devcontainer.json")) || (existsSync(main) && !/"name": "BuildBanyan"/.test(readFileSync(main, "utf8")));   // never replace the project's own setup
  const files = [join(dir, ".github", "workflows", "buildbanyan.yml"), taken ? join(dir, ".devcontainer", "buildbanyan", "devcontainer.json") : main];
  for (const [i, f] of files.entries()) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, fill(i ? "devcontainer.json" : "github-build.yml")); }
  return { files, second: taken };
}

export interface CloudSession { number: number; title: string; url: string; state: "waiting" | "working" | "ready" | "failed" | "merged" | "closed"; pull?: string; run?: string; updated: string }

/** A session is an issue with the label, the pull request made from it and its latest run. Pure, so it can be tested. */
export function joinSessions(issues: any[], pulls: any[], runs: any[]): CloudSession[] {
  return issues.map((i) => {
    const pr = pulls.find((p) => p.headRefName === `${LABEL}/issue-${i.number}`), run = runs.filter((r) => [i.number, pr?.number].some((n) => n && r.displayTitle === `BuildBanyan #${n}`) && !["skipped", "cancelled"].includes(r.conclusion)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    const state = pr?.state === "MERGED" ? "merged" : i.state === "CLOSED" ? "closed" : run && run.status !== "completed" ? "working" : run && run.conclusion && run.conclusion !== "success" ? "failed" : pr ? "ready" : "waiting";
    return { number: i.number, title: i.title, url: i.url, state, pull: pr?.url, run: run?.url, updated: i.updatedAt } as CloudSession;
  });
}

export const repos = async (): Promise<string[]> => (await list(["repo", "list", "--json", "nameWithOwner", "--limit", "50"])).map((r) => r.nameWithOwner);
export async function cloudSessions(repo: string): Promise<{ repo: string; ready: boolean; open: string; sessions: CloudSession[] }> {
  const r = repoName(repo), has = gh(["api", `repos/${r}/contents/.github/workflows/buildbanyan.yml`, "--jq", ".name"]).then(() => true, (e) => { if (/404|not found/i.test(e.message)) return false; throw e; });
  const [ready, issues, pulls, runs] = await Promise.all([has,
    list(["issue", "list", "-R", r, "--label", LABEL, "--state", "all", "--limit", "30", "--json", "number,title,state,url,updatedAt"]),
    list(["pr", "list", "-R", r, "--state", "all", "--limit", "60", "--json", "headRefName,url,state,number"]),
    list(["run", "list", "-R", r, "--limit", "60", "--json", "status,conclusion,url,displayTitle,createdAt,workflowName"]).then((x) => x.filter((y) => y.workflowName === "BuildBanyan"), () => []),
  ]);
  return { repo: r, ready, open: `https://codespaces.new/${r}`, sessions: joinSessions(issues, pulls, runs) };
}
export async function startCloud(repo: string, task: string): Promise<{ url: string }> {
  const r = repoName(repo), text = task.trim(); if (!text) throw new Error("Write what you want built"); const title = text.split("\n")[0].slice(0, 100);
  return { url: await gh(["issue", "create", "-R", r, "--title", title, "--label", LABEL, "--body-file", "-"], text) };
}
export async function replyCloud(repo: string, number: number, text: string): Promise<{ url: string }> {
  if (!Number.isInteger(number) || number < 1) throw new Error("Which session?"); if (!text.trim()) throw new Error("Write a reply");
  return { url: await gh(["issue", "comment", String(number), "-R", repoName(repo), "--body-file", "-"], `/build ${text.trim()}`) };
}
