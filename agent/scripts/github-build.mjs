/**
 * Builds on GitHub's own machines, started from an issue. Used by .github/workflows/buildbanyan.yml (harness github setup).
 *
 *   node github-build.mjs agent      job 1: read-only access to the repository. Runs the agent on the issue, leaves out/change.patch and out/summary.md
 *   node github-build.mjs publish    job 2: never runs the agent or the project's code. Turns the patch into a branch and a pull request, and answers on the issue
 *
 * Only an owner, member or collaborator can start it, and only their words reach the agent: on a public repository anyone can open an issue.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]), LABEL = "buildbanyan", COMMAND = /^\s*\/build\b[ \t]*/i;
const env = process.env, OUT = resolve(env.BB_OUT ?? "out"), REPO = resolve(env.BB_REPO ?? "."), HARNESS = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "harness.mjs");
const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { cwd: REPO, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...o }); if (r.status !== 0 && !o.may) throw new Error(`${cmd} ${args[0]}: ${(r.stderr || r.error?.message || "").trim().slice(0, 600)}`); return r; };
const git = (...a) => run("git", a).stdout.trim();

/** What the event asks for, or why nothing is done. Pure, so the rules can be tested. */
export function request(event) {
  const i = event.issue, c = event.comment; if (!i) return { skip: "not an issue" };
  if (c) {
    if (!COMMAND.test(c.body ?? "")) return { skip: "the comment does not start with /build" };
    if (!TRUSTED.has(c.author_association)) return { skip: "only people who can change this repository can start a build" };
  } else if (event.action !== "labeled" || event.label?.name !== LABEL) return { skip: `the ${LABEL} label was not added` };
  const own = TRUSTED.has(i.author_association), more = c ? c.body.replace(COMMAND, "").trim() : "";
  if (!own && !more) return { skip: "this issue was written by someone outside the project. Write what you want after /build" };
  const task = [own ? `${i.title}\n\n${i.body ?? ""}`.trim() : "", more ? `${own ? "The latest request, which comes first if they differ:\n" : ""}${more}` : ""].filter(Boolean).join("\n\n");
  return { number: i.number, title: own ? i.title : more.split("\n")[0].slice(0, 80), pull: !!i.pull_request, task };
}
export const branchFor = (n) => `buildbanyan/issue-${n}`;
/** Model text shown on GitHub: no names pinged, nothing that closes other issues. */
export const quiet = (s) => String(s).replace(/@(?=\w)/g, "@\u200b").replace(/\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(\s*:?\s+)#(?=\d)/gi, "$1$2#\u200b").slice(0, 30_000);

async function branchOf(q) {   // a comment on a pull request carries on with that pull request's branch, if BuildBanyan made it
  if (!q.pull) return branchFor(q.number);
  const r = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}/repos/${env.GITHUB_REPOSITORY}/pulls/${q.number}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error(`could not read pull request ${q.number} (${r.status})`);
  const p = await r.json(); if (p.head.repo?.full_name !== env.GITHUB_REPOSITORY || !/^buildbanyan\/issue-\d+$/.test(p.head.ref)) return null;
  return p.head.ref;
}

async function agent() {
  mkdirSync(OUT, { recursive: true });
  const save = (o) => writeFileSync(join(OUT, "result.json"), JSON.stringify(o, null, 2)), q = request(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")));
  if (q.skip) { console.log(`Nothing to do: ${q.skip}`); return save({ skip: q.skip, number: null }); }
  const fail = (error) => { console.log(error); save({ number: q.number, title: q.title, error }); };
  if (!env.BUILDBANYAN_KEY) return fail("No key yet. Add your AI service's key to this repository as a secret named BUILDBANYAN_KEY.");
  if (!env.BUILDBANYAN_MODEL || !env.BUILDBANYAN_URL) return fail("The workflow file does not name a model. Run the setup command again.");
  const branch = await branchOf(q); if (!branch) return fail("This pull request was not made by BuildBanyan, so it is left alone.");
  const more = run("git", ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`], { may: true }).status === 0;
  git("checkout", "-q", "-B", branch, more ? `refs/remotes/origin/${branch}` : "HEAD"); const base = git("rev-parse", "HEAD");
  const home = resolve(env.BB_HOME ?? join(OUT, "..", "bb-home")); mkdirSync(home, { recursive: true });
  // risky commands are refused: nobody is there to be asked
  writeFileSync(join(home, "config.yaml"), `model:\n  provider: openai\n  base_url: ${JSON.stringify(env.BUILDBANYAN_URL)}\n  name: ${JSON.stringify(env.BUILDBANYAN_MODEL)}\n  api_key_env: BUILDBANYAN_KEY\napprovals:\n  mode: deny\n`);
  writeFileSync(join(home, ".env"), `BUILDBANYAN_KEY=${env.BUILDBANYAN_KEY}\n`, { mode: 0o600 });
  const prompt = `${q.task}\n\nYou are working alone in this repository${more ? ", on work you started earlier" : ""}. Nobody can answer questions, so make sensible choices and say which. Read the project first, make the change, add or update a test for it, and run the tests. Do not commit, push or change files under .github. Finish with a short summary in plain words: what changed, how you checked it, and anything left to do.`;
  const child = { ...env, STITAP_ROOT: home }; for (const k of ["GITHUB_TOKEN", "GH_TOKEN", "BUILDBANYAN_KEY", "ACTIONS_RUNTIME_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"]) delete child[k];
  const r = spawnSync(process.execPath, [HARNESS, "--cwd", REPO, "--json", "--goal", q.title, "-q", prompt], { cwd: REPO, env: child, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: Number(env.BB_MINUTES ?? 50) * 60_000, stdio: ["ignore", "pipe", "inherit"] });
  let said = {}; try { said = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* stopped before it could answer */ }
  git("reset", "-q", "--soft", base); git("add", "-A", "--", ".", ":(exclude).github"); const patch = run("git", ["diff", "--cached", "--binary", base, "--", ".", ":(exclude).github"]).stdout;
  writeFileSync(join(OUT, "change.patch"), patch); writeFileSync(join(OUT, "summary.md"), String(said.final ?? ""));
  save({ number: q.number, title: q.title, branch, base, more, pull: q.pull, changed: patch.trim() !== "", error: said.error ? String(said.error).slice(0, 500) : said.final === undefined ? (r.error?.code === "ETIMEDOUT" ? "It ran out of time." : "The agent stopped before it finished.") : null });
}

async function publish() {
  const q = JSON.parse(readFileSync(join(OUT, "result.json"), "utf8")); if (q.skip || !Number.isInteger(q.number)) return console.log(`Nothing to publish. ${q.skip ?? ""}`);
  const gh = (args, input) => run("gh", args, { input }), say = (text) => gh(["issue", "comment", String(q.number), "--body-file", "-"], text), summary = existsSync(join(OUT, "summary.md")) ? quiet(readFileSync(join(OUT, "summary.md"), "utf8")).trim() : "";
  if (!q.changed) return void say(`${q.error ? `BuildBanyan could not finish: ${quiet(q.error)}` : "BuildBanyan made no changes."}\n\n${summary}\n\nTo try again, comment \`/build\` with more detail.`);
  if (!/^buildbanyan\/issue-\d+$/.test(q.branch) || !/^[0-9a-f]{40}$/.test(q.base)) throw new Error("unexpected branch");
  const patch = join(OUT, "change.patch"); if (/^(?:diff --git .*|(?:---|\+\+\+|rename (?:from|to)) .*)[ /]\.github\//m.test(readFileSync(patch, "utf8"))) throw new Error("the change touches .github, which BuildBanyan never does");
  git("checkout", "-q", "-B", q.branch, q.base); git("apply", "--index", "--binary", patch);
  run("git", ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-F", "-"], { input: `${q.title}\n` }); git("push", "-q", "origin", `HEAD:refs/heads/${q.branch}`);
  const note = q.error ? `**Not finished:** ${quiet(q.error)}\n\n` : "", n = q.branch.split("-").pop(), open = JSON.parse(gh(["pr", "list", "--head", q.branch, "--state", "open", "--json", "url"]).stdout || "[]")[0]?.url;
  if (open) return void say(`${note}${summary}\n\nThe pull request is updated: ${open}`);
  const url = gh(["pr", "create", "--draft", "--head", q.branch, "--title", quiet(q.title), "--body-file", "-"], `${note}${summary}\n\nCloses #${n}\n\nMade by [BuildBanyan](https://github.com/stitaP/buildbanyan). Read the change before you merge it. To ask for more, comment \`/build\` and what you want.`).stdout.trim();
  say(`${q.error ? "Part of the work is ready" : "Ready for you to look at"}: ${url}`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await ({ agent, publish }[process.argv[2]] ?? (() => { console.error("usage: github-build.mjs agent|publish"); process.exit(2); }))();
