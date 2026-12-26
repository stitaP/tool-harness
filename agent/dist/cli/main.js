/** `harness` command-line entry point. */
import { importPlan } from "../kanban/plan.js";
import { enrichBoard, describeEnrich } from "../kanban/enrich.js";
import { designToBoard } from "../kanban/design.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, watch, openSync, readSync, closeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { Runtime, VERSION } from "../runtime/runtime.js";
import { ConfigStore, resolveHome } from "../config.js";
import { repl } from "./repl.js";
import { resourcePath } from "../util/resources.js";
import { doctor } from "./doctor.js";
import { browserCommand } from "./browser-cmd.js";
import { setup } from "./setup.js";
import { startServer } from "../server/http.js";
import { GatewayManager, approvePairing } from "../gateway/manager.js";
import { serveMcp } from "../mcp/server.js";
import { presetConfig, presetList } from "../mcp/presets.js";
import { runBatch } from "../batch/runner.js";
import { exportSession } from "../runtime/export.js";
import { insights } from "../runtime/commands.js";
import { stringifyYaml, parseScalar } from "../util/yaml.js";
import { bold, cyan, gray, green, magenta, red, toolLine } from "./ui.js";
/** A Rust engine binary: the environment setting, then what `./start.sh engine setup` installed, then a source checkout. */
function engineBin(name, envName, checkout) {
    if (process.env[envName])
        return process.env[envName];
    const installed = join(process.env.STITAP_ROOT ?? join(homedir(), ".stitap"), "engine", "bin", name + (process.platform === "win32" ? ".exe" : ""));
    const found = [installed, checkout].find((p) => existsSync(p));
    if (!found)
        throw new Error(`${name} is not installed. Run ./start.sh engine setup${name === "rust_trainer" ? " --with-trainer (it needs an access key)" : ""}, or set ${envName}.`);
    return found;
}
export function parseArgs(argv) {
    const flags = {};
    const cmd = [];
    const valueFlags = { "--agents": "agents", "--data": "data", "--doc": "doc", "--run": "run", "--trainer": "trainer", "--rie-server": "rie-server", "--judges": "judges", "--guide": "guide", "--lessons": "lessons", "--baseline": "baseline", "--base": "base", "--endpoint": "endpoint", "--note": "note", "--old-doc": "old-doc", "--target-on": "target-on", "--from-lessons": "from-lessons", "--valid-grounded": "valid-grounded", "--probe-s": "probe-s", "--interval": "interval", "--minutes": "minutes", "--only": "only", "--card": "card", "--epic": "epic", "--scope": "scope", "--max": "max", "--searches": "searches", "--stories": "stories", "-p": "profile", "--profile": "profile", "--cwd": "cwd", "-m": "model", "--model": "model", "--resume": "resume", "-r": "resume", "--port": "port", "--host": "host", "-q": "query", "--query": "query", "--format": "format", "--deliver": "deliver", "--out": "out", "--facts": "facts", "--rounds": "rounds", "--attempts": "attempts", "--facts-checked": "factsChecked", "--redo": "redo", "--topics": "topics", "--research-context": "researchContext", "--budget-mb": "budgetMb", "--brief": "brief", "--projects": "projects", "--concurrency": "concurrency", "--days": "days", "--name": "name", "--skills": "skills", "--goal": "goal", "--base-url": "base-url", "--provider": "provider", "--context-window": "context-window", "--project": "project", "--tests": "tests", "--key": "key", "--test": "test", "--type": "type", "--parent": "parent", "--reply": "reply", "--to": "to", "--board": "board", "--file": "file", "--path": "path", "--desc": "desc", "--folder": "folder", "--in": "in", "--title": "title", "--status": "status", "--assignee": "assignee", "--external": "external" };
    const BOOL = new Set(["--vocab", "--dry-run", "--probe", "--force", "--resolve", "--include-done", "--apply", "--writes-tests", "--commit", "--check-links", "--primary", "--with-boards", "--no-prior-art", "--no-research", "--no-video", "--no-phone", "--fresh", "--lean", "--replan", "--regap", "--enrich", "--yes", "--yolo", "--json", "-v", "--verbose", "-f", "--follow", "--errors", "--now", "--gateway", "--no-open", "-h", "--help", "--version"]);
    let queryFromRest = false;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (valueFlags[a]) {
            const next = argv[i + 1];
            // never swallow another flag as the value: `-q --yolo "task"` means query = "task"
            if (next === undefined || BOOL.has(next) || valueFlags[next]) {
                if (valueFlags[a] === "query")
                    queryFromRest = true;
                continue;
            }
            flags[valueFlags[a]] = argv[++i];
            continue;
        }
        if (a.startsWith("--") && a.includes("=")) {
            const [k, v] = a.slice(2).split("=");
            flags[k] = v;
            continue;
        }
        if (a === "--vocab")
            flags.vocab = true;
        else if (a === "--enrich")
            flags.enrich = true;
        else if (a === "--yes")
            flags.yes = true;
        else if (a === "--yolo")
            flags.yolo = true;
        else if (a === "--probe")
            flags.probe = true;
        else if (a === "--dry-run")
            flags.dryRun = true;
        else if (a === "--json")
            flags.json = true;
        else if (a === "-v" || a === "--verbose")
            flags.verbose = true;
        else if (a === "-f" || a === "--follow")
            flags.follow = true;
        else if (a === "--errors")
            flags.errors = true;
        else if (a === "--now")
            flags.now = true;
        else if (a === "--gateway")
            flags.gateway = true;
        else if (a === "--no-open")
            flags.noOpen = true;
        else if (a === "--no-research")
            flags.noResearch = true;
        else if (a === "--no-prior-art")
            flags.noPriorArt = true;
        else if (a === "--fresh")
            flags.fresh = true;
        else if (a === "--replan")
            flags.replan = true;
        else if (a === "--regap")
            flags.regap = true;
        else if (a === "--commit")
            flags.commit = true;
        else if (a === "--check-links")
            flags.checkLinks = true;
        else if (a === "--research")
            flags.research = true;
        else if (a === "--research-again")
            flags.researchAgain = true;
        else if (a === "--lean")
            flags.lean = true;
        else if (a === "--primary")
            flags.primary = true;
        else if (a === "--with-boards")
            flags.withBoards = true;
        else if (a === "-h" || a === "--help")
            flags.help = true;
        else if (a === "--version")
            flags.version = true;
        // any other no-value flag in BOOL becomes its camelCase name (measured: --replan was listed in BOOL but never set)
        else if (BOOL.has(a) && a.startsWith("--"))
            flags[a.slice(2).replace(/-([a-z])/g, (_m, c) => c.toUpperCase())] = true;
        else
            cmd.push(a);
    }
    if (queryFromRest && !flags.query && cmd.length)
        flags.query = cmd.splice(0).join(" ");
    return { cmd, flags };
}
const HELP = `${bold("harness")} — stitaP agent runtime ${VERSION}

${bold("Chat")}
  harness                         interactive terminal chat
  harness "task…"  |  -q "task"   one-shot: run a task and print the result (--json for JSON)
  harness ui                      start the server and open the web chat
  harness --resume <session>      continue a session (with -q: send one more message to it)

${bold("Server & integrations")}
  harness serve [--port 7420] [--host 127.0.0.1] [--gateway]   web chat + API + OpenAI-compatible /v1 + cron/kanban workers
  harness gateway                 serve + Telegram/Discord/Slack/webhook gateway
  harness mcp serve               expose tools over MCP (stdio) for Claude Desktop, Cursor, VS Code…
  harness mcp list                status of configured MCP servers
  harness mcp presets | add <preset> [args]   one-line setup: filesystem, fetch, sqlite, postgres, memory
  harness pairing list | approve <code>

${bold("Setup")}
  harness setup                   first-run wizard          harness doctor        diagnose
  harness browser setup           install browser control (uses your Chrome if installed)
  harness browser chrome          start your Chrome with a debug port and attach the agent to it
  harness browser status          which browser the agent will use
  harness model [name] [--base-url …] [--provider openai|anthropic]
  harness config get <key> | set <key> <value> | path | show
  harness secret set <NAME> <value>                          (stored in ~/.stitap/.env)

${bold("Automation")}
  harness cron list | add "<schedule>" "<prompt>" [--deliver telegram:<id>] | run <id> | pause <id> | resume <id> | rm <id> | tick
  harness site board <spec.md> --project <dir> [--facts ..] [--board n]   draft kanban board with one card per page (code-written checks, site tools only)
  harness site publish --out <site dir> [--projects <dir>] [--yes]   creates the chosen CMS and front-end projects from the catalog, starts the CMS, pushes the checked pages, builds the front-end and checks every page (without --yes it only lists what it would download)
  harness site capture <url|site folder> --out <dir> [--no-video] [--no-phone]   full-page desktop and phone pictures and a scroll video (.webm) of every page (pages from sitemap.xml or the home page links; a folder is served on 127.0.0.1); index.md lists them
  harness site look <url> --out <dir> [--brief text]   measure a reference site's look (palette, fonts, type scale, sections, motion) and let the model describe its mood; the stack choice and the pack's brand colour follow it (inspired by, never copied); saved in content/look.json
  harness site stack <spec.md> --out <dir> [--budget-mb 4096]   the model picks the front-end framework and headless CMS from the catalog packs that can take pushed content (shortlisted by site kind and memory); saved in content/stack.json
  harness site research <spec.md> --out <dir> --topics "Kinnal,Nirmal" [--research-context "India handicraft toys"]   looks the names up on the web (sandboxed browser on the flint profile); the model writes facts with verbatim quotes, the harness keeps a fact only if the quote is on the page; the next site build uses them
  harness site build <spec.md> --out <dir> [--facts research-notes.md] [--rounds 2] [--attempts 3] [--fresh] [--redo a,b] [--base-url https://..] [--check-links] [--commit] [--research [--research-again] [--research-context ..]]   --research looks up the names the site mentions without a source and writes again the pages that name them; resumes a stopped run (pages written under older page rules are redone); builds a static website from the spec with the model: one schema-checked JSON per page, rendered and checked by the harness
  harness kanban design <doc|folder|url> --project <dir> [--board n] [--searches 12] [--no-research] [--no-prior-art] [--lean] [--fresh] [--replan] [--regap]   researched draft board (MF010 features, US0101 stories); resumes an unfinished run, --lean for slow models and small builds
  harness kanban approve <board> [keys…]   reviewed draft tickets → ready
  harness kanban wiki [build [--only a,b] [--max N] [--force] | show <module> | check]   capability wiki: a short how-to-reuse page per module (written from its code and tests, checked against its exports), shown to later cards with the ready tools
  harness kanban swarm [fix <project> | build <app dirs…> | video [project] [--title App]] [--agents N|a,b] [--board name] [--max N] [--interval S] [--minutes M] [--probe] [--probe-s S] [--no-video]   several models work the active board at once (fix: the harness checks a project — tests, syntax, imports, pages, gap docs — plans cards that never share a file and fixes them with N agents, 2 by default; build: design → approve → swarm → videos for each app folder, one after another; live view at /swarm in the web UI) (config agents.<name>.swarm: model, key, strengths, max_parallel); the Manager assigns each card to the best healthy agent; at most 30 cards at once; timeline in .stitap/swarm.jsonl; touch STOP to finish
  harness kanban goldfish [board] [--card KEY | --epic KEY] [--scope board,epics,cards] [--max N] [--include-done] [--resolve] [--apply]   fresh-context review (Google Elephant-Goldfish Model personas): zoom-out on the board, design critic + structural on epics, implementation readiness + codebase fit on cards; comments on the cards and a report; --resolve proposes fixes, --apply writes them
  harness kanban done <key> | enrich [board] | import … [--enrich] | projects | project new|show|update|use|archive|unarchive|delete|folder add/set/rm|attach … | boards | board new <name> [--project <dir>] [--in <project>] [--desc ..] | board show|update <name> [--to ..] [--desc ..] [--project <dir>] [--in <project>] | board project <name> --project <dir> | update <key> [--title ..] [--status ..] [--folder ..] | rm <key> --yes | board use|rename|archive|unarchive|clear|delete|save|restore <name> [--yes] | move <keys> --to <board> | link <key> <type> <key> | list | board | report | show <key> | add "<title>" [--type epic | --parent MF001] [--goal ..] [--test "<cmd>"] | comment <key> "<text>" [--reply <id>] | run | resume | test <key> | verify <key> | gentests <key> | regression [key] | sync <key> | import <planDir> --project <dir> [--tests <dir>]
  harness kanban hybrid [--apply] [--external claude]   split the board: small self-contained cards to the local model, hard ones (UI, security, integration, money, no test) to an external worker; assign <key> local|claude|<name>; add … --assignee <name>
  harness github setup [--cwd <repo>] [--base-url <url>] [-m <model>]   build on GitHub's machines: label an issue "buildbanyan" (or comment /build …) and get a pull request
  harness batch <prompts.jsonl> --out traj.jsonl [--concurrency 4]

${bold("Data")}
  harness finetune run --data <dataset dir> --doc <manual.md> --model <base.gguf> [--target=0.8] [--rounds=8]   train → serve → evaluate with swarm judges → add data for failed facts → repeat until the held-out pass rate reaches the target; harness finetune dashboard --run <dir> (live page) | status
  harness dataset update <new manual.md> --base <old dataset dir> --out <new dir>   rebuild only what changed in the manual (re-checks old pairs, writes pairs for new text, keeps held-out questions)
  harness dataset snapshot <manual.md> --out <dataset dir>   record the sections a dataset was made from (needed once for datasets made before updates existed)
  harness dataset qa <manual.md> --out <dir> [--agents a,b,c] [--passes=2]   several swarm agents write closed-book Q&A from a manual, a different agent fact-checks each pair; writes sft_train.jsonl, sft_valid.jsonl, report.md (resumes from <dir>/cache)
  harness sessions [list | show <id> | export <id> --format md|json|sharegpt | rm <id>]
  harness skills [list | show <name>]     harness memory     harness insights [--days 7]
  harness logs [-f] [--errors]

${bold("Flags")}  -p/--profile <name>  --cwd <dir>  -m/--model <name>  --yolo  -v/--verbose
`;
async function makeRuntime(f, extra = {}) {
    const rt = await Runtime.create({ profile: f.profile, cwd: f.cwd ? resolve(f.cwd) : process.cwd(), mcp: extra.mcp });
    if (f.model)
        rt.cfg.data.model = { ...rt.cfg.data.model, name: f.model };
    return rt;
}
function openBrowser(url) {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    try {
        spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
    }
    catch { /* headless */ }
}
async function oneShot(f, prompt) {
    const rt = await makeRuntime(f);
    // --resume <id> continues an existing session (scripted fix-and-retry loops); otherwise start a new one
    const resumed = f.resume ? rt.db.getSession(f.resume) : null;
    if (f.resume && !resumed) {
        console.error(`no session ${f.resume} (see: harness sessions list)`);
        await rt.shutdown();
        process.exitCode = 2;
        return;
    }
    const s = resumed ?? rt.createSession({ source: "cli", title: prompt.slice(0, 60) });
    if (f.yolo)
        rt.approvals.yoloSessions.add(s.id);
    rt.attached.set(s.id, 1);
    let streamed = false;
    if (!f.json)
        rt.on("event", (ev) => {
            if (ev.sessionId !== s.id)
                return;
            if (ev.type === "token") {
                process.stdout.write(ev.text);
                streamed = true;
            }
            if (ev.type === "assistant_step" && streamed) {
                process.stdout.write("\n");
                streamed = false;
            }
            if (ev.type === "tool_start")
                process.stderr.write(toolLine(ev.name, ev.args) + "\n");
            if (ev.type === "tool_end" && !ev.ok)
                process.stderr.write(red(`  ✗ ${String(ev.result).split("\n")[0].slice(0, 200)}\n`));
            if (ev.type === "approval_request")
                process.stderr.write(red(`  ⚠ needs approval (${ev.reason}): ${ev.command} — denied in one-shot mode (use --yolo or the interactive chat)\n`));
        });
    rt.on("event", (ev) => { if (ev.sessionId === s.id && ev.type === "clarify_request")
        rt.respondClarify(ev.id, null); }); // nobody can answer in one-shot mode: without this it waits 15 minutes
    if (f.goal)
        rt.db.setMeta(`goal:${s.id}`, { text: f.goal === "true" ? prompt : f.goal, status: "active", turns: 0, max_turns: rt.cfg.data.goals.max_turns, created_at: Date.now() });
    const r = await rt.send(s.id, prompt, { source: "cli", approvalMode: f.yolo ? "yolo" : "deny" });
    await rt.waitIdle(s.id);
    const last = [...rt.db.getMessages(s.id)].reverse().find((m) => m.role === "assistant" && !m.tool_calls?.length);
    const final = last?.content ?? r.final;
    if (f.json)
        console.log(JSON.stringify({ session: s.id, final, error: r.error ?? null, iterations: r.iterations, tool_calls: r.toolCalls, usage: r.usage }));
    else if (!streamed)
        console.log(final);
    else
        process.stdout.write("\n");
    await rt.shutdown();
    process.exitCode = r.error ? 1 : 0;
}
export async function main(argv) {
    const { cmd, flags: f } = parseArgs(argv);
    if (f.version) {
        console.log(VERSION);
        return;
    }
    if (f.help || cmd[0] === "help") {
        console.log(HELP);
        return;
    }
    if (f.query)
        return oneShot(f, f.query);
    const [c, ...rest] = cmd;
    switch (c) {
        case undefined: {
            const rt = await makeRuntime(f);
            await repl(rt, { sessionId: f.resume, yolo: f.yolo });
            await rt.shutdown();
            return;
        }
        case "serve":
        case "ui":
        case "gateway":
        case "daemon": {
            const rt = await makeRuntime(f);
            const srv = await startServer(rt, { port: f.port ? Number(f.port) : undefined, host: f.host });
            rt.startBackground();
            await rt.storeBridge.load();
            console.log(`${green("●")} stitaP agent ${VERSION} serving ${bold(srv.url)}  ${gray(`(model ${rt.cfg.data.model.name}, home ${rt.home})`)}`);
            console.log(gray(`  web chat: ${srv.url}/   API token: ${join(rt.home, "server.token")}   OpenAI-compatible: ${srv.url}/v1`));
            if (c === "gateway" || f.gateway) {
                const gw = new GatewayManager(rt);
                const started = await gw.start(srv);
                console.log(gray(`  gateway: ${started.join(", ") || "no platforms enabled (see gateway: in config.yaml)"}`));
            }
            if (c === "ui" && !f.noOpen)
                openBrowser(`${srv.url}/`);
            const stop = async () => { console.log(gray("\nshutting down…")); await srv.close(); await rt.shutdown(); process.exit(0); };
            process.on("SIGINT", stop);
            process.on("SIGTERM", stop);
            await new Promise(() => undefined);
            return;
        }
        case "mcp": {
            if (rest[0] === "serve") {
                const rt = await makeRuntime(f);
                await serveMcp(rt);
                await rt.shutdown();
                return;
            }
            if (rest[0] === "presets") {
                console.log(`MCP presets:\n${presetList()}`);
                return;
            }
            if (rest[0] === "add") {
                const home = resolveHome(f.profile), cfg = new ConfigStore(home);
                const [, preset, ...pargs] = rest;
                try {
                    const entry = presetConfig(preset ?? "", pargs, process.cwd());
                    cfg.set(`mcp_servers.${f.name ?? preset}`, entry);
                    console.log(`added MCP server "${f.name ?? preset}": ${[entry.command, ...(entry.args ?? [])].join(" ")}\nrestart the chat (or run \`harness mcp list\`) to connect`);
                }
                catch (e) {
                    console.error(e.message);
                    process.exitCode = 1;
                }
                return;
            }
            const rt = await makeRuntime(f);
            console.log(rt.mcp.summary());
            for (const conn of rt.mcp.conns.values())
                for (const t of conn.tools)
                    console.log(`  ${conn.name}.${t.name}: ${(t.description ?? "").slice(0, 100)}`);
            await rt.shutdown();
            return;
        }
        case "setup": {
            const cfg = new ConfigStore(resolveHome(f.profile));
            await setup(cfg);
            return;
        }
        case "browser": {
            const home = resolveHome(f.profile);
            const cfg = new ConfigStore(home);
            process.exitCode = await browserCommand(cfg, home, rest[0], f);
            return;
        }
        case "doctor": {
            const rt = await makeRuntime(f);
            process.exitCode = await doctor(rt, { quick: rest[0] === "quick" });
            await rt.shutdown();
            return;
        }
        case "model": {
            const cfg = new ConfigStore(resolveHome(f.profile));
            if (rest[0])
                cfg.set("model.name", rest[0]);
            if (f["base-url"])
                cfg.set("model.base_url", f["base-url"]);
            if (f.provider)
                cfg.set("model.provider", f.provider);
            if (f["context-window"])
                cfg.set("model.context_window", Number(f["context-window"]));
            console.log(stringifyYaml({ model: cfg.data.model }));
            return;
        }
        case "config": {
            const cfg = new ConfigStore(resolveHome(f.profile));
            const [sub, key, ...v] = rest;
            if (sub === "path")
                console.log(cfg.path);
            else if (sub === "get")
                console.log(stringifyYaml(cfg.get(key) ?? null));
            else if (sub === "set") {
                cfg.set(key, parseScalar(v.join(" ")));
                console.log(green(`${key} = ${JSON.stringify(cfg.get(key))}`));
            }
            else
                console.log(stringifyYaml(cfg.data));
            return;
        }
        case "github": {
            // builds on GitHub's machines, started from an issue: write the workflow into a repository
            const dir = resolve(f.cwd ?? process.cwd());
            if (cmd[1] !== "setup")
                throw new Error("usage: harness github setup [--cwd <repository folder>] [--base-url <service address>] [-m <model>]");
            if (!existsSync(join(dir, ".git")))
                throw new Error(`${dir} is not a git repository`);
            const cfg = new ConfigStore(resolveHome(f.profile)), url = String(f["base-url"] ?? cfg.data.model.base_url), model = String(f.model ?? cfg.data.model.name);
            if (/\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0|10\.|192\.168\.)/.test(url))
                throw new Error(`${url} is on your own computer, and GitHub's machines cannot reach it. Choose an online service: harness github setup --base-url https://openrouter.ai/api/v1 -m <model>`);
            const out = join(dir, ".github", "workflows", "buildbanyan.yml");
            mkdirSync(dirname(out), { recursive: true });
            writeFileSync(out, readFileSync(resourcePath("templates/github-build.yml"), "utf8").replace("__URL__", () => JSON.stringify(url)).replace("__MODEL__", () => JSON.stringify(model)));
            console.log(`Written: ${out}\n  service ${url}, model ${model}\n\nThen, in that folder:\n  1. gh secret set BUILDBANYAN_KEY        paste the service's key; it is stored by GitHub, never in the code\n  2. gh label create buildbanyan\n  3. commit and push the workflow file to the main branch\n  4. On GitHub: Settings, Actions, General, tick "Allow GitHub Actions to create and approve pull requests"\n\nNow write an issue that says what you want, and add the buildbanyan label.`);
            return;
        }
        case "secret": {
            const cfg = new ConfigStore(resolveHome(f.profile));
            if (rest[0] === "set" && rest[1]) {
                cfg.setSecret(rest[1], rest[2] ?? "");
                console.log(green(`saved ${rest[1]} to ${join(cfg.home, ".env")}`));
            }
            else
                console.log(Object.keys(cfg.env).join("\n") || "(no secrets)");
            return;
        }
        case "cron": {
            const rt = await makeRuntime(f, { mcp: rest[0] === "run" || rest[0] === "tick" });
            const [sub = "list", a1, a2] = rest;
            if (sub === "list")
                for (const j of rt.cron.list())
                    console.log(`${j.id}  [${j.enabled ? "on " : "off"}] ${j.schedule_text.padEnd(18)} next ${new Date(j.next_run).toLocaleString()} → ${j.deliver}  ${j.name}`);
            else if (sub === "add") {
                const j = rt.cron.create({ schedule: a1, prompt: a2, deliver: f.deliver, name: f.name, skills: f.skills?.split(",") });
                console.log(green(`added ${j.id} (${j.schedule}), next run ${new Date(j.next_run).toLocaleString()}`));
            }
            else if (sub === "run")
                console.log(await rt.cron.run(a1));
            else if (sub === "pause" || sub === "resume") {
                rt.cron.update(a1, { enabled: sub === "resume" });
                console.log("ok");
            }
            else if (sub === "rm" || sub === "remove")
                console.log(rt.cron.remove(a1) ? "removed" : "not found");
            else if (sub === "tick") {
                const n = await rt.cron.tick();
                console.log(`fired ${n} job(s)`);
                await new Promise((r) => setTimeout(r, 500));
                while (rt.cron.running?.size)
                    await new Promise((r) => setTimeout(r, 500));
            }
            await rt.shutdown();
            return;
        }
        case "kanban": {
            const rt = await makeRuntime(f);
            const [sub = "list", a1, a2] = rest;
            const K = rt.kanban;
            try {
                if (sub === "done") {
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    const v = await K.complete(c.id, "user");
                    console.log(`${K.fmt(v.card)} — ${v.detail}`);
                }
                else if (sub === "add") {
                    // a card whose goal names the test file its check runs writes that test itself, so it may start before the file exists
                    const named = !!f.test && !!f.goal && String(f.test).split(/\s+/).some((t) => /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$/.test(t) && String(f.goal).includes(t));
                    console.log(K.create({ title: a1, body: f.goal ?? "", test_cmd: f.test, type: f.type, parent: f.parent, cwd: f.cwd, folder: f.folder, assignee: f.assignee, writes_tests: !!f.writesTests || named }).key);
                }
                else if (sub === "assign") { // hybrid mode: kanban assign KEY local|claude|<name>
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    if (!a2)
                        throw new Error("usage: kanban assign KEY local|claude|<name>");
                    // a different agent starts with a fresh attempt budget: the old agent's failures say nothing about the new one
                    // (pixel4a-lab, 2026-11-29: "Attempt 6 of 5" right after reassigning laguna's cards to minimax)
                    const next = a2 === "local" ? undefined : a2;
                    console.log(K.fmt(K.update(c.id, { assignee: next, ...(next !== c.assignee ? { attempts: 0, same_failures: 0 } : {}) }, { by: "user", reason: `assigned to ${a2}` })));
                    try {
                        const { execFileSync } = await import("node:child_process");
                        const gd = execFileSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: K.projectDirOf(K.get(c.id)) }).toString().trim();
                        K.writeExternalKeys(gd);
                    }
                    catch { /* not a git project */ }
                }
                else if (sub === "swarm") {
                    // kanban swarm [build <app dirs…>] [--max N] [--interval S] [--minutes M] [--probe]: several models work at once; the Manager assigns cards
                    const S = await import("../kanban/swarm.js");
                    const agentsArg = f.agents ? String(f.agents) : "";
                    const o = { board: f.board, count: /^\d+$/.test(agentsArg) ? Number(agentsArg) : undefined, only: agentsArg && !/^\d+$/.test(agentsArg) ? agentsArg.split(",").map((x) => x.trim()).filter(Boolean) : undefined, max: f.max ? Number(f.max) : undefined, intervalS: f.interval ? Number(f.interval) : undefined, minutes: f.minutes ? Number(f.minutes) : undefined, probeS: f["probe-s"] ? Number(f["probe-s"]) : undefined, probeOnly: !!f.probe };
                    if (a1 === "fix") {
                        // kanban swarm fix <project> [--agents N|a,b] [--max N] [--dry-run]: find what is wrong, plan cards that never share files, fix with the swarm
                        const F = await import("../kanban/fixer.js");
                        const dir = resolve(a2 ?? process.cwd());
                        // the workers' sandbox may write only to listed folders: the project asked to be fixed is added for this run
                        const term = rt.cfg.data.terminal ?? {};
                        if (Array.isArray(term.sandbox_write) && !term.sandbox_write.some((w) => dir.startsWith(resolve(w.replace(/^~(?=\/)/, homedir()))))) {
                            term.sandbox_write.push(dir);
                            console.log(`fix: sandbox may write to ${dir} for this run`);
                        }
                        if (!f.dryRun)
                            S.ensureRepo(dir);
                        console.log(`fix: checking ${dir}`);
                        const ps = await F.findProblems(dir, (l) => console.log(l));
                        if (!ps.length) {
                            console.log("fix: no problems found (tests pass, syntax, imports, pages and gap docs are clean)");
                            return;
                        }
                        for (const p of ps)
                            console.log(`  - [${p.kind}] ${p.title}${p.files.length ? ` (${p.files.join(", ")})` : ""}`);
                        if (f.dryRun) {
                            const pv = F.previewFix(ps);
                            console.log(`fix (dry run): ${pv.length} card(s) for ${ps.length} problem(s); no two cards share a file; nothing created`);
                            for (const c of pv)
                                console.log(`  ${c.title}${c.files.length ? ` — ${c.files.join(", ")}` : ""}`);
                            return;
                        }
                        const plan = F.planFixBoard(rt, dir, ps);
                        console.log(`fix: board "${plan.board}" with ${plan.cards.length} card(s) for ${plan.problems} problem(s); no two cards share a file`);
                        for (const c of plan.cards)
                            console.log(`  ${c.key} ${c.title}`);
                        const r = await S.runSwarm(rt, { ...o, board: plan.board, project: dir, count: o.count ?? (o.only ? undefined : 2) });
                        console.log(`fix: ${r.done} done, ${r.open} open (${r.reason}); timeline ${r.log}`);
                    }
                    else if (a1 === "build") {
                        const dirs = rest.slice(2).filter((x) => !x.startsWith("-"));
                        if (!dirs.length)
                            throw new Error("usage: kanban swarm build <app folder>… (each with design/*.md)");
                        const r = await S.buildApps(rt, dirs, { ...o, searches: f.searches ? Number(f.searches) : undefined, videos: !f.noVideo });
                        for (const x of r)
                            console.log(`${x.app}: ${x.done} done, ${x.open} open (${x.reason})`);
                    }
                    else if (a1 === "video") {
                        const dir = resolve(a2 ?? K.list().find((c) => c.cwd)?.cwd ?? process.cwd());
                        await S.recordSwarmVideos(dir, f.title ?? dir.split("/").pop(), f.out ?? join(S.swarmMediaDir(), "out"));
                    }
                    else
                        await S.runSwarm(rt, o);
                }
                else if (sub === "hybrid") { // kanban hybrid [--apply] [--external claude]: suggest (and set) who works each open card
                    const { planHybrid, hybridSummary } = await import("../kanban/hybrid.js");
                    const picks = planHybrid(K.list().filter((c) => c.status !== "done"), f.external ?? "claude");
                    console.log(hybridSummary(picks));
                    if (f.apply) {
                        for (const p of picks) {
                            const c = K.get(p.key);
                            if (c && (c.assignee ?? "local") !== p.assignee)
                                K.update(c.id, { assignee: p.assignee === "local" ? undefined : p.assignee }, { by: "user", reason: "hybrid plan" });
                        }
                        console.log("assignees set: `kanban run` now works only the local cards");
                    }
                    else
                        console.log("(suggestion only — add --apply to set it)");
                }
                else if (sub === "run") {
                    K.recover();
                    let ready = K.ready();
                    // only cards waiting out a model API back-off: wait for the first one instead of reporting "no ready cards"
                    if (!ready.length && K.nextRetry()) {
                        const ms = Math.max(0, K.nextRetry() - Date.now());
                        console.log(`waiting ${Math.ceil(ms / 60_000)} min for the model API back-off`);
                        await new Promise((r) => setTimeout(r, ms + 1000));
                        ready = K.ready();
                    }
                    for (const card of ready.slice(0, rt.cfg.data.kanban.workers)) {
                        const done = await K.work(card.id);
                        console.log(`${done.key ?? done.id} → ${done.status}`);
                    }
                    if (!ready.length)
                        console.log("no ready cards");
                }
                else if (sub === "resume") {
                    const r = K.recover();
                    console.log(`re-queued ${r.length} interrupted card(s)`);
                }
                else if (sub === "show")
                    console.log(K.show(a1));
                else if (sub === "board" && !a1)
                    console.log(K.board());
                else if (sub === "report")
                    console.log(K.report());
                else if (sub === "comment") {
                    K.comment(a1, a2, "user", f.reply);
                    console.log("ok");
                }
                // reuse: the ready tools matched to a card, a search of the capability index, and the board's reuse rate
                else if (sub === "match") {
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    const m = await K.matchReuse(c);
                    console.log(m.reuse?.length ? m.reuse.map((r) => `${r.id} [${r.kind}, ${r.score}] ${r.summary.slice(0, 120)}\n  use: ${r.how ?? ""}\n  matches: ${r.hits.join(", ")}`).join("\n") : "no ready tools match this card");
                }
                else if (sub === "caps") {
                    const { matchCapabilities } = await import("../kanban/capabilities.js");
                    const cwd = f.cwd ? resolve(f.cwd) : process.cwd();
                    const caps = await K.capabilitiesAt(cwd);
                    const by = {};
                    for (const c of caps)
                        by[c.kind] = (by[c.kind] ?? 0) + 1;
                    console.log(`${caps.length} capabilities: ${Object.entries(by).map(([k, n]) => `${n} ${k}`).join(", ")} (shared index: ${K.globalIndex()})`);
                    const query = rest.slice(1).filter((x) => !x.startsWith("--")).join(" ");
                    if (query)
                        for (const { cap, hits } of matchCapabilities(query, caps, { max: 12, perKind: 5, min: 2 }))
                            console.log(`- ${cap.id} [${cap.kind}] ${(cap.summary || cap.name).slice(0, 110)}  (${hits.join(", ")})`);
                }
                else if (sub === "harvest") {
                    const r = K.harvestDone();
                    console.log(`recorded ${r.modules} module(s) from ${r.cards} finished card(s) in the capability index`);
                }
                else if (sub === "reuse") {
                    const cards = K.list().filter((c) => c.type !== "epic" && c.tool_use);
                    const t = cards.reduce((s, c) => ({ terminal: s.terminal + c.tool_use.terminal, ready: s.ready + c.tool_use.ready, all: s.all + c.tool_use.other }), { terminal: 0, ready: 0, all: 0 });
                    const withReuse = K.list().filter((c) => c.reuse?.length).length;
                    console.log(`cards measured: ${cards.length}; tool calls: ${t.all} (terminal ${t.terminal}, ready tools ${t.ready} = ${t.all ? Math.round(100 * t.ready / t.all) : 0}%)`);
                    console.log(`cards with matched ready tools: ${withReuse}; cards that used one: ${cards.filter((c) => c.tool_use.ready_ids.length).length}`);
                    for (const c of cards)
                        console.log(`  ${c.key}: ready ${c.tool_use.ready}/${c.tool_use.other}${c.tool_use.ready_ids.length ? ` — used ${c.tool_use.ready_ids.join(", ")}` : ""}`);
                }
                // re-planning: change a card's status, check or files, with the reason recorded on the card
                //   kanban set US0164 status=backlog note="dropped: duplicate of US01525"   kanban set US0181 test_cmd="pytest fleet -q"
                else if (sub === "set") {
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    const patch = {};
                    let note = "";
                    for (const kv of rest.slice(2)) {
                        const m = /^([a-z_]+)=(.*)$/s.exec(kv);
                        if (!m)
                            throw new Error(`expected key=value, got ${kv}`);
                        const [, k, v] = m;
                        if (k === "note")
                            note = v;
                        else if (k === "status") {
                            if (!["backlog", "ready", "blocked", "review"].includes(v))
                                throw new Error(`status must be backlog, ready, blocked or review (use "kanban done" for done)`);
                            patch.status = v;
                        }
                        else if (k === "test_cmd")
                            patch.test_cmd = v || undefined;
                        else if (k === "files")
                            patch.files = v ? v.split(",").map((x) => x.trim()).filter(Boolean) : [];
                        else if (k === "writes_tests")
                            patch.writes_tests = v === "true";
                        else if (k === "priority")
                            patch.priority = Number(v);
                        else if (k === "depends")
                            patch.depends_on = v ? v.split(",").map((x) => { const d = K.get(x.trim()); if (!d)
                                throw new Error(`no card ${x}`); return d.id; }) : [];
                        else
                            throw new Error(`can set status, test_cmd, files, writes_tests, priority, depends or note — not ${k}`);
                    }
                    const changed = Object.entries(patch).map(([k, v]) => `${k} → ${k === "depends_on" ? v.map((id) => K.get(id)?.key ?? id).join(", ") || "(none)" : Array.isArray(v) ? v.join(", ") : v ?? "(none)"}`).join("; ");
                    if (Object.keys(patch).length)
                        K.update(c.id, { ...patch, ...(patch.status === "ready" ? { same_failures: 0, last_failure: undefined } : {}) }, { by: "user", reason: note || "re-plan" });
                    if (note || changed)
                        K.comment(c.id, `Re-plan: ${changed || "no field changed"}${note ? `. ${note}` : ""}`, "user");
                    console.log(`${K.fmt(K.get(a1))}${changed ? ` — ${changed}` : ""}`);
                }
                else if (sub === "test") {
                    const t = await K.runTests(a1);
                    console.log(`exit ${t.code}\n${t.output}`);
                }
                else if (sub === "verify") {
                    const v = await K.verify(a1);
                    console.log(v.markdown);
                    if (!v.ok)
                        process.exitCode = 1;
                }
                else if (sub === "screens") {
                    const { screenProblems, formatScreenProblems } = await import("../kanban/screens.js");
                    const ps = screenProblems(resolve(a1 || process.cwd()));
                    console.log(ps.length ? formatScreenProblems(ps) : "no screen problems found");
                    if (ps.length)
                        process.exitCode = 1;
                }
                else if (sub === "gentests")
                    console.log(`wrote ${K.genTests(a1)}`);
                else if (sub === "regression")
                    console.log(await K.regression(a1));
                else if (sub === "sync")
                    console.log(`linked ${await K.syncCommits(a1)} commit(s)`);
                else if (sub === "import") {
                    console.log(importPlan(K, { planDir: a1, projectDir: f.project, testsDir: f.tests, board: f.board }));
                    if (f.enrich)
                        console.log(describeEnrich(await enrichBoard(rt, { onProgress: (m) => console.log(gray("  " + m)) })));
                }
                else if (sub === "design") {
                    if (!a1)
                        throw new Error("usage: kanban design <file|folder|url> --project <dir> [--board name] [--searches 12] [--stories 8] [--no-research] [--no-prior-art] [--lean] [--fresh] [--replan]");
                    const r = await designToBoard(rt, { source: a1, project: f.project ?? process.cwd(), board: f.board, research: !f.noResearch, priorArt: f.noPriorArt ? false : undefined, maxSearches: f.searches !== undefined ? Number(f.searches) : undefined, storiesPerEpic: f.stories !== undefined ? Number(f.stories) : undefined, fresh: !!f.fresh, lean: !!f.lean, replan: !!f.replan, regap: !!f.regap,
                        onProgress: (p) => console.log(gray(`  [${p.stage}] ${p.message}`)) });
                    console.log(`draft board "${r.board.name}": ${r.stories} stories in ${r.epics} epics, ${r.findings} research findings\nreport: ${r.report}${r.gaps.length ? `\nreview found ${r.gaps.length} gap(s) — read the report` : ""}\nreview the tickets, then: kanban approve "${r.board.name}"`);
                }
                else if (sub === "approve") {
                    const r = K.boards.approve(a1 ?? K.boards.active().name, { keys: rest.slice(2) });
                    console.log(`approved ${r.approved.length} ticket(s) on "${r.board.name}"${r.approved.length ? "; it is the active board (kanban run / dispatch to start)" : ""}`);
                }
                else if (sub === "enrich")
                    console.log(describeEnrich(await enrichBoard(rt, { board: a1 ?? f.board, onProgress: (m) => console.log(gray("  " + m)) })));
                else if (sub === "boards")
                    console.log(K.describeBoards());
                else if (sub === "projects")
                    console.log(K.projects.describe());
                else if (sub === "project") {
                    const P = K.projects, act = a1, nm = a2 ?? "";
                    const pr = () => nm || P.active()?.id || (() => { throw new Error("name the project"); })();
                    if (act === "new") {
                        const p = P.create(nm, { description: f.desc, folders: f.path ? [{ name: f.folder ?? "code", path: f.path }] : [], boards: f.board ? [f.board] : [] });
                        console.log(`project "${p.name}" created${p.folders.length ? ` (${p.folders[0].name} = ${p.folders[0].path})` : ""}; kanban project use "${p.name}" to open it`);
                    }
                    else if (act === "show" || !act)
                        console.log(nm ? P.show(nm) : P.active() ? P.show(P.active().id) : P.describe());
                    else if (act === "update" || act === "rename") {
                        const p = P.update(pr(), { name: f.to ?? (act === "rename" ? rest.slice(3).join(" ") || undefined : undefined), description: f.desc });
                        console.log(`project "${p.name}" updated`);
                    }
                    else if (act === "use") {
                        const r = P.use(nm);
                        console.log(`active project "${r.project.name}", board "${r.board.name}"`);
                    }
                    else if (act === "archive")
                        console.log(`archived project "${P.archive(pr()).name}" and its boards`);
                    else if (act === "unarchive")
                        console.log(`unarchived project "${P.unarchive(pr()).name}"`);
                    else if (act === "delete") {
                        if (!f.yes)
                            console.log(`this deletes project "${nm}"${f.withBoards ? " and its boards (snapshots first)" : " (its boards are kept, without a project)"}; files are not touched. Add --yes to proceed.`);
                        else {
                            const r = P.delete(pr(), { deleteBoards: !!f.withBoards });
                            console.log(`deleted project; boards ${f.withBoards ? "deleted" : "kept"}: ${r.boards.join(", ") || "none"}${r.snapshots.length ? `\nsnapshots: ${r.snapshots.join(", ")}` : ""}`);
                        }
                    }
                    else if (act === "folder") {
                        const [, , op, proj, fname, fpath] = rest;
                        const show = (p) => console.log(`"${p.name}" folders: ${p.folders.map((x) => `${x.primary ? "★" : ""}${x.name}=${x.path}`).join(", ") || "none"}`);
                        if (op === "add")
                            show(P.addFolder(proj, { name: fname, path: fpath ?? f.path, primary: !!f.primary, note: f.desc }));
                        else if (op === "set" || op === "update")
                            show(P.updateFolder(proj, fname, { path: fpath ?? f.path, new_name: f.to, primary: f.primary, note: f.desc }));
                        else if (op === "rm" || op === "remove")
                            show(P.removeFolder(proj, fname));
                        else
                            console.log("usage: kanban project folder add|set|rm <project> <name> [<path>] [--path <dir>] [--to <new name>] [--primary]");
                    }
                    else if (act === "attach")
                        console.log(`board "${P.attach(nm, rest.slice(3).join(" ") || f.in || "").name}" ${rest[3] || f.in ? "is in the project now" : "is out of its project"}`);
                    else
                        console.log("usage: kanban project new <name> [--path <dir>] [--folder code] [--desc ..] | show|use|archive|unarchive <name> | update <name> [--to <new>] [--desc ..] | delete <name> [--with-boards] --yes | folder add|set|rm … | attach <board> <project>");
                }
                else if (sub === "update") {
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    if (f.status === "done") {
                        const v = await K.complete(c.id, "user");
                        console.log(`${K.fmt(v.card)} — ${v.detail}`);
                    }
                    else
                        console.log(K.fmt(K.update(c.id, { ...(f.title ? { title: f.title } : {}), ...(f.goal !== undefined ? { body: f.goal, attempts: 0, same_failures: 0 } /* a rewritten story starts its attempts over: earlier ones were against the old text */ : {}), ...(f.test !== undefined ? { test_cmd: f.test || undefined } : {}), ...(f.status ? { status: f.status } : {}),
                            ...(f.folder !== undefined ? { folder: f.folder ? K.projects.checkFolder(c.board, f.folder) : undefined } : {}), ...(f.cwd !== undefined ? { cwd: f.cwd || undefined } : {}), ...(f.parent ? { parent: f.parent } : {}), ...(f.writesTests ? { writes_tests: true } : {}) }, { by: "user" })));
                }
                else if (sub === "wiki") {
                    // capability wiki: build (backfill) / show <id> / check (stale or missing pages)
                    const W = await import("../kanban/wiki.js");
                    const idx = K.globalIndex();
                    const caps = (await K.capabilitiesAt(process.cwd())).filter((c) => c.kind === "module" && (c.project || /^example:/.test(c.id)) && !/\/tests?\/|\.test\./.test(c.source));
                    const pick = f.only ? caps.filter((c) => String(f.only).split(",").some((x) => c.id.includes(x))) : caps;
                    if (a1 === "show") {
                        const c = caps.find((x) => x.id === a2 || x.id.endsWith(a2 ?? ""));
                        console.log(c ? W.readPage(idx, c) ?? "(no current page)" : `no module ${a2}`);
                    }
                    else if (a1 === "check") {
                        let ok = 0;
                        for (const c of pick) {
                            if (W.readPage(idx, c))
                                ok++;
                            else
                                console.log(`missing or stale: ${c.id}`);
                        }
                        console.log(`${ok}/${pick.length} module(s) have a current wiki page`);
                    }
                    else {
                        const prov = rt.providerFor("");
                        const chat = async (system, user, maxTokens) => (await prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], maxTokens, temperature: 0.2, stream: true, tier: "strong" })).content ?? "";
                        const todo = pick.filter((c) => f.force || !W.readPage(idx, c)).slice(0, f.max ? Number(f.max) : undefined);
                        let n = 0, next = 0;
                        await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => { while (next < todo.length) {
                            const c = todo[next++];
                            const out = await W.buildPage(chat, idx, c).catch((e) => { console.log(`  ${c.id}: ${e?.message ?? e}`); return null; });
                            if (out) {
                                n++;
                                console.log(`  ${c.id} → ${out}`);
                            }
                            else
                                console.log(`  ${c.id}: no correct page`);
                        } }));
                        console.log(`wrote ${n}/${todo.length} wiki page(s) in ${W.wikiDir(idx)}`);
                    }
                }
                else if (sub === "goldfish") {
                    // fresh-context review of a board, its epics and cards (Google's Elephant-Goldfish Model personas, vendored)
                    const { goldfishReview } = await import("../kanban/goldfish.js");
                    const r = await goldfishReview(rt, { board: a1 || f.board, card: f.card, epic: f.epic, scopes: f.scope ? String(f.scope).split(",") : undefined, includeDone: !!f.includeDone, max: f.max ? Number(f.max) : undefined, resolve: !!f.resolve, apply: !!f.apply, onProgress: (m) => console.log(`  ${m}`) });
                    const n = (s) => r.findings.filter((x) => x.severity === s).length;
                    console.log(`goldfish review of "${r.board}": ${r.reviewed} review(s) · ${n("Blocker")} blocker · ${n("Major")} major · ${n("Nit")} nit${r.failed.length ? ` · ${r.failed.length} failed` : ""}${r.resolutions.length ? ` · ${r.resolutions.filter((x) => x.applied).length}/${r.resolutions.length} card(s) fixed` : ""}`);
                    console.log(`report: ${r.report}`);
                }
                else if (sub === "rm" || sub === "delete") {
                    const c = K.get(a1);
                    if (!c)
                        throw new Error(`no card ${a1}`);
                    const kids = c.type === "epic" ? K.listAll().filter((x) => x.parent === c.key) : [];
                    if (!f.yes)
                        console.log(`this deletes ${c.key} "${c.title}"${kids.length ? ` and its ${kids.length} ticket(s)` : ""}. Add --yes to proceed.`);
                    else {
                        for (const k of kids)
                            K.removeCard(k.id);
                        K.removeCard(c.id);
                        console.log(`deleted ${c.key}${kids.length ? ` and ${kids.length} ticket(s)` : ""}`);
                    }
                }
                else if (sub === "board") {
                    const act = a1, nm = rest.slice(2).join(" ") || a2 || "";
                    if (act === "show")
                        console.log(K.boards.show(nm || K.boards.active().name));
                    else if (act === "update")
                        console.log(K.boards.show(K.boards.update(a2 || K.boards.active().name, { name: f.to, description: f.desc, project: f.project, project_id: f.in }).id));
                    else if (act === "new") {
                        const b0 = K.boards.create(nm, f.desc, f.project);
                        const b = f.in ? K.projects.attach(b0.id, f.in) : b0;
                        K.boards.use(b.id);
                        console.log(`board "${b.name}" created and active${b.project ? ` (project ${b.project})` : ""}`);
                    }
                    else if (act === "project") {
                        const b = K.boards.setProject(a2 || K.boards.active().name, f.project ?? rest.slice(3).join(" "));
                        console.log(b.project ? `"${b.name}" works in ${b.project}` : `"${b.name}" has no project folder`);
                    }
                    else if (act === "use")
                        console.log(`active board: "${K.boards.use(nm).name}"`);
                    else if (act === "rename")
                        console.log(`renamed to "${K.boards.rename(a2, rest.slice(3).join(" ")).name}"`);
                    else if (act === "archive")
                        console.log(`archived "${K.boards.archive(nm).name}"`);
                    else if (act === "unarchive")
                        console.log(`unarchived "${K.boards.unarchive(nm).name}"`);
                    else if (act === "save")
                        console.log(`saved to ${K.boards.save(nm || K.boards.active().name, f.file)}`);
                    else if (act === "restore")
                        console.log(`restored as "${K.boards.restore(a2, f.name).name}" (kanban board use "<name>" to open it)`);
                    else if (act === "clear" || act === "delete") {
                        const target = nm || K.boards.active().name;
                        if (!f.yes)
                            console.log(`this ${act === "clear" ? "removes every ticket from" : "deletes"} "${target}" (a snapshot is saved first). Add --yes to proceed.`);
                        else {
                            const x = act === "clear" ? K.boards.clear(target) : K.boards.delete(target);
                            console.log(`removed ${x.removed} ticket(s); snapshot ${x.snapshot}`);
                        }
                    }
                    else
                        console.log("usage: kanban board new <name> [--project <dir>] | project <name> --project <dir> | use|rename|archive|unarchive|clear|delete|save|restore <name>");
                }
                else if (sub === "move")
                    console.log(`moved ${K.boards.move(rest.slice(1), f.to)} ticket(s)`);
                else if (sub === "link")
                    console.log((() => { const r = K.boards.link(a1, rest.slice(2, -1).join(" ") || "relates to", rest[rest.length - 1]); return `${K.get(a1)?.key} ${r.type} ${r.key}${r.pending ? " (pending)" : ""}`; })());
                else if (sub === "unlink")
                    console.log(`removed ${K.boards.unlink(a1, a2)} link(s)`);
                else
                    for (const k of K.list())
                        console.log(K.fmt(k));
            }
            catch (e) {
                console.error(`kanban: ${e.message}`);
                process.exitCode = 1;
            }
            await rt.shutdown();
            return;
        }
        case "site": {
            const [sub = "", spec] = rest;
            if (sub === "board") {
                if (!spec || !f.project)
                    throw new Error("usage: site board <spec.md> --project <dir> [--facts specs/research-notes.md] [--board name]");
                const { createSiteBoard } = await import("../site/board.js");
                const rt = await makeRuntime(f, { mcp: false });
                const r = createSiteBoard(rt, { spec, project: String(f.project), board: f.board, facts: f.facts });
                console.log(`draft board "${r.board}": ${r.cards.length - 1} page cards (${r.cards.join(", ")})\nreview them, then: kanban approve "${r.board}" and kanban run`);
                return;
            }
            const webDeps = async (rt) => {
                const { searchWebResilient, extractUrl, wikipediaSearch } = await import("../tools/web.js");
                return {
                    // no hits: say why (every provider's error), so the research log explains itself
                    search: async (q, n) => { const r = await searchWebResilient(rt, q, n); if (!r.hits.length && r.errors.length)
                        throw new Error(r.errors.join("; ")); return r.hits; },
                    read: (url) => extractUrl(rt, url, 40000),
                    encyclopedia: (q, n) => wikipediaSearch(rt, q, n),
                };
            };
            if (sub === "publish") {
                if (!f.out)
                    throw new Error("usage: site publish --out <site dir> [--projects <dir>] [--yes]");
                const { runPublish } = await import("../site/publish.js");
                const { loadStack } = await import("../site/stack.js");
                const { siteTemplateTool, loadCatalog } = await import("../tools/sitetemplate.js");
                const { pageCheckAvailable, checkPages, checkUrls } = await import("../tools/pagecheck.js");
                const { join: jn, resolve: rs } = await import("node:path");
                const out = rs(String(f.out));
                const stack = loadStack(jn(out, "content"));
                if (!stack)
                    throw new Error(`no ${jn(out, "content", "stack.json")}: run harness site stack first`);
                const parent = rs(String(f.projects ?? `${out}-stack`));
                const cat = loadCatalog();
                const toCreate = [stack.cms, stack.frontend].map((id) => cat.find((t) => t.id === id)).filter((t) => !!t);
                if (!f.yes) {
                    console.log(`site publish will use ${stack.frontend} + ${stack.cms} (chosen by ${stack.by === "model" ? "the model" : "the harness"}).\nIt creates projects in ${parent} that are not there yet, downloading:\n${toCreate.map((t) => `- ${t.id}: ${t.upstream} (${t.license}) at ${t.source.type === "git" ? t.source.commit.slice(0, 12) : t.source.command.split(" ").find((w) => /@\d/.test(w))}, then its npm dependencies (several hundred MB)`).join("\n")}\nRun again with --yes to go ahead.`);
                    return;
                }
                const rt = await makeRuntime(f, { mcp: false });
                const sess = rt.createSession({ source: "cli", cwd: parent });
                const ctx = rt.toolContext(sess.id, new AbortController().signal, "yolo");
                // every step runs in the harness's own terminal backend, so the profile's sandbox (seatbelt, docker) applies to
                // the CMS server and the front-end build exactly as it does to the agent's commands
                const q = (v) => `'${v.replace(/'/g, `'\\''`)}'`;
                const withEnv = (env, cmd) => `${Object.entries(env).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${cmd}`;
                console.log(gray(`  [sandbox] ${rt.terminal.describe()}`));
                if (rt.terminal.name === "seatbelt") {
                    const t = rt.cfg.data.terminal;
                    const home = process.env.HOME ?? "";
                    const writable = [process.cwd(), ...(t.sandbox_write ?? [])].map((p) => rs(p.replace(/^~(?=\/)/, home)));
                    const need = [];
                    if (!t.sandbox_network)
                        need.push("terminal.sandbox_network: true (npm and the generators download packages; the build fetches web fonts)");
                    for (const d of [parent, rs(home, ".npm")])
                        if (!writable.some((w) => d === w || d.startsWith(`${w}/`)))
                            need.push(`${d} in terminal.sandbox_write`);
                    if (need.length)
                        throw new Error(`site publish runs in this profile's sandbox (${rt.terminal.describe()}), which does not allow what it needs:\n- ${need.join("\n- ")}\nAdd these to the profile (a separate publish profile keeps the agent's own commands offline), then run again.`);
                }
                const r = await runPublish({ outDir: out, projectsDir: parent }, {
                    createProject: async (id, name, dir, vars) => {
                        const msg = String(await siteTemplateTool.handler({ action: "create", id, name, dir, install: true, ...vars }, ctx));
                        if (/^(error|BLOCKED)/.test(msg))
                            throw new Error(`site_template ${id}: ${msg}`);
                        console.log(gray(msg.split("\n").map((l) => `    ${l}`).join("\n")));
                        return jn(dir, name);
                    },
                    run: async (cmd, cwd, env, timeoutS) => {
                        const r = await rt.terminal.exec(cmd, { cwd, timeoutMs: timeoutS * 1000, env });
                        return { code: r.timedOut ? 124 : (r.exitCode ?? 1), output: r.output + (r.timedOut ? `\n(timed out after ${timeoutS} s)` : "") };
                    },
                    startServer: async (cmd, cwd, env, readyUrl, timeoutS) => {
                        const ch = rt.terminal.spawnBackground(withEnv(env, cmd), cwd).child;
                        let log = "";
                        ch.stdout?.on("data", (d) => { log = (log + d).slice(-20000); });
                        ch.stderr?.on("data", (d) => { log = (log + d).slice(-20000); });
                        let exited = false;
                        ch.on("close", () => { exited = true; });
                        const stop = async () => { try {
                            process.kill(-ch.pid, "SIGTERM");
                        }
                        catch { /* gone */ } };
                        const until = Date.now() + timeoutS * 1000;
                        while (Date.now() < until) {
                            if (exited)
                                throw new Error(`the CMS stopped while starting:\n${log.slice(-2000)}`);
                            try {
                                const res = await fetch(readyUrl);
                                if (res.status < 500)
                                    return { stop, log: () => log };
                            }
                            catch { /* not up yet */ }
                            await new Promise((w) => setTimeout(w, 2000));
                        }
                        await stop();
                        throw new Error(`the CMS did not answer ${readyUrl} within ${timeoutS} s:\n${log.slice(-2000)}`);
                    },
                    ...(pageCheckAvailable() ? {
                        pageCheck: (root, pages, o) => checkPages(root, pages, o),
                        urlCheck: (base, paths, o) => checkUrls(base, paths, o),
                    } : {}),
                    progress: (stage, message) => console.log(gray(`  [${stage}] ${message}`)),
                });
                console.log(`${r.ok ? "published" : "published with problems"}: ${r.pages.filter((p) => p.ok).length}/${r.pages.length} pages built (${r.stack.frontend} + ${r.stack.cms})\nsite: ${r.distDir}\nCMS: ${r.cmsDir} (npm run dev, then /admin)\nreport: ${r.reportPath}`);
                if (!r.ok)
                    process.exitCode = 1;
                await rt.shutdown();
                return;
            }
            if (sub === "capture") {
                // site capture <url|built site folder> --out <dir> [--no-video] [--no-phone]: pictures and scroll videos of every page
                if (!spec || !f.out)
                    throw new Error("usage: site capture <url|site folder> --out <dir> [--no-video] [--no-phone]");
                const { captureSite } = await import("../site/capture.js");
                const r = await captureSite(spec, { out: String(f.out), video: !f.noVideo, phone: !f.noPhone, progress: (m) => console.log(gray(`  [capture] ${m}`)) });
                const ok = r.shots.filter((s) => !s.error).length;
                console.log(`captured ${ok}/${r.shots.length} page(s): ${r.shots.reduce((n, s) => n + (s.desktop ? 1 : 0) + (s.phone ? 1 : 0), 0)} picture(s), ${r.shots.filter((s) => s.video).length} video(s)\nfolder: ${r.dir}\nindex: ${r.index}`);
                return;
            }
            if (sub === "look") {
                // site look <reference-url> --out <dir> [--brief "what the new site is"]: measure a reference site's look for this site
                if (!spec || !f.out)
                    throw new Error("usage: site look <reference-url> --out <dir> [--brief text]");
                if (!/^https?:\/\//.test(spec))
                    throw new Error("site look needs the reference site's URL (https://…)");
                const { studyLook, inspectPage, saveLook, lookText } = await import("../site/look.js");
                const { mkdirSync: mk } = await import("node:fs");
                const { join: jn } = await import("node:path");
                const rt = await makeRuntime(f, { mcp: false });
                const prov = rt.providerFor("");
                const l = await studyLook(spec, { inspect: (u) => inspectPage(u), chat: (req) => prov.chat(req), progress: (m) => console.log(gray(`  [look] ${m}`)) }, f.brief ? String(f.brief) : "");
                const dir = jn(String(f.out), "content");
                mk(dir, { recursive: true });
                saveLook(dir, l);
                console.log(`${lookText(l)}\n(described by ${l.by === "model" ? "the model" : "the harness, from the measurements"})\nsaved ${jn(dir, "look.json")}`);
                await rt.shutdown();
                return;
            }
            if (sub === "stack") {
                if (!spec || !f.out)
                    throw new Error("usage: site stack <spec.md> --out <dir> [--budget-mb 4096]");
                const { chooseStack, saveStack } = await import("../site/stack.js");
                const { readFileSync: rd, mkdirSync: mk } = await import("node:fs");
                const { join: jn } = await import("node:path");
                const rt = await makeRuntime(f, { mcp: false });
                const prov = rt.providerFor("");
                const { loadLook, lookText } = await import("../site/look.js");
                const look = loadLook(jn(String(f.out), "content"));
                if (look)
                    console.log(gray(`  [stack] using the look of ${look.reference}`));
                const s = await chooseStack({ spec: rd(spec, "utf8"), ...(f.budgetMb ? { budgetMb: Number(f.budgetMb) } : {}), ...(look ? { look: lookText(look) } : {}) }, { chat: (req) => prov.chat(req), progress: (stage, message) => console.log(gray(`  [${stage}] ${message}`)) });
                const dir = jn(String(f.out), "content");
                mk(dir, { recursive: true });
                saveStack(dir, s);
                console.log(`${s.kind} site: ${s.frontend} + ${s.cms} (chosen by ${s.by === "model" ? "the model" : "the harness, fallback"}): ${s.reason}\ncandidates: front-ends ${s.candidates.frontends.join(", ")}; CMS ${s.candidates.cms.join(", ")}\nsaved ${jn(dir, "stack.json")}`);
                await rt.shutdown();
                return;
            }
            if (sub === "research") {
                if (!spec || !f.out || !f.topics)
                    throw new Error('usage: site research <spec.md> --out <dir> --topics "name1,name2" [--research-context "what the site is about"]');
                const { runResearch, contextFromName } = await import("../site/research.js");
                const { siteFromSpec } = await import("../site/static-site.js");
                const { readFileSync: rd } = await import("node:fs");
                const { join: jn } = await import("node:path");
                const rt = await makeRuntime(f, { mcp: false });
                const prov = rt.providerFor("");
                const site = siteFromSpec(rd(spec, "utf8"));
                const topics = String(f.topics).split(",").map((x) => x.trim()).filter(Boolean);
                const r = await runResearch({ topics, context: f.researchContext ?? contextFromName(site.name), contentDir: jn(String(f.out), "content"), checked: new Date().toISOString().slice(0, 10) }, { chat: (req) => prov.chat(req), ...(await webDeps(rt)), progress: (stage, message) => console.log(gray(`  [${stage}] ${message}`)) });
                for (const x of r.results)
                    console.log(`${x.topic}: ${x.findings.length} fact(s) kept${x.findings.length ? "" : ` (${x.tried.slice(-3).map((t) => `${t.url ? `${t.url}: ` : ""}${t.note}`).join("; ") || "no search results"})`}`);
                console.log(`${r.calls} model call(s); facts in ${jn(String(f.out), "content", "research.md")}; the next site build writes again the pages that name these`);
                await rt.shutdown();
                return;
            }
            if (sub !== "build" || !spec || !f.out)
                throw new Error("usage: site build <spec.md> --out <dir> [--facts research-notes.md] [--rounds 2] [--attempts 3] [--fresh] [--base-url https://..] [--check-links] [--commit] [--redo index,about] [--research] | site research <spec.md> --out <dir> --topics a,b | site board <spec.md> --project <dir>");
            const { runSitePipeline } = await import("../site/pipeline.js");
            const { pageCheckAvailable, checkPages } = await import("../tools/pagecheck.js");
            const { readFileSync: rd } = await import("node:fs");
            const { dirname: dn, join: jn } = await import("node:path");
            const rt = await makeRuntime(f, { mcp: false });
            const prov = rt.providerFor("");
            const facts = f.facts ?? jn(dn(spec), "research-notes.md");
            const factsText = rd(facts, "utf8");
            // when the facts were gathered: a date written in the file, else the day the file was last saved
            const { statSync: st } = await import("node:fs");
            const { factsDateIn } = await import("../site/pipeline.js");
            const factsDate = factsDateIn(factsText) ?? st(facts).mtime.toISOString().slice(0, 10);
            const r = await runSitePipeline({ spec: rd(spec, "utf8"), facts: factsText, outDir: String(f.out),
                maxFixRounds: f.rounds !== undefined ? Number(f.rounds) : undefined, maxAttempts: f.attempts !== undefined ? Number(f.attempts) : undefined, fresh: !!f.fresh,
                baseUrl: f["base-url"], factsChecked: f.factsChecked ?? factsDate, checkLinks: !!f.checkLinks, commit: !!f.commit,
                ...(f.redo ? { redo: String(f.redo).split(",").map((x) => x.trim()).filter(Boolean) } : {}),
                research: !!f.research, researchAgain: !!f.researchAgain, ...(f.researchContext ? { researchContext: String(f.researchContext) } : {}) }, { chat: (req) => prov.chat(req), progress: (stage, message) => console.log(gray(`  [${stage}] ${message}`)),
                ...(pageCheckAvailable() ? { pageCheck: async (root, pages) => checkPages(root, pages) } : {}),
                ...(f.research ? await webDeps(rt) : {}) });
            console.log(`${r.ok ? "site passes the checker" : "site has problems"}: ${r.pages.filter((p) => p.ok).length}/${r.pages.length} pages ok, ${r.calls} model calls, ${r.seconds} s${r.commit ? `, committed ${r.commit}` : ""}${r.researched?.length ? `\nresearched: ${r.researched.map((x) => `${x.topic} (${x.facts} fact${x.facts === 1 ? "" : "s"})`).join(", ")}` : ""}${r.warnings.length ? `\n${r.warnings.map((w) => `warning: ${w}`).join("\n")}` : ""}\nreport: ${r.reportPath}`);
            if (!r.ok)
                process.exitCode = 1;
            return;
        }
        case "finetune": {
            // finetune run --data <dataset dir> --doc <manual.md> --model <base.gguf> [--run <dir>] [--target=0.8] [--rounds=8] [--epochs=3 --rank=16 --lr=2e-4 --layers=12 --maxlen=768] [--agents a,b] [--judges a,b] [--port=8082]
            // finetune dashboard --run <dir> [--port=7450]      finetune status --run <dir>
            const sub = rest[0] ?? "status";
            const home = process.env.HOME ?? "";
            const runDir = resolve(String(f.run ?? (f.data ? join(String(f.data), "finetune") : "finetune-run")));
            const { readState, runFinetune } = await import("../finetune/loop.js");
            if (sub === "dashboard") {
                const { startFinetuneDashboard } = await import("../finetune/dashboard.js");
                const d = await startFinetuneDashboard(runDir, Number(f.port) || 7450);
                console.log(`fine-tuning dashboard: ${d.url}  (reading ${runDir})`);
                if (!f.noOpen)
                    openBrowser(d.url);
                await new Promise(() => { });
            }
            else if (sub === "status") {
                const s = readState(runDir);
                if (!s) {
                    console.log("no run in " + runDir);
                    return;
                }
                console.log(`${s.status} · ${s.phase} · round ${s.round} · ${s.message}`);
                for (const r of s.rounds) {
                    const e = r.eval?.stats;
                    console.log(`  ${r.n === 0 ? "before" : "r" + r.n}  pairs ${r.trainPairs}  epochs ${r.hyper.epochs}  held-out ${e ? Math.round(e.valid.passRate * 100) + "%" : "-"}  train-q ${e ? Math.round(e.probe.passRate * 100) + "%" : "-"}  ${r.phase}`);
                }
            }
            else if (sub === "bench") {
                // finetune bench --endpoint http://127.0.0.1:8081/v1/chat/completions --data <dataset dir> [--run <dir>] [--runs=3]
                const { runBench, saveSpeed } = await import("../finetune/bench.js");
                const r = await runBench({ endpoint: String(f.endpoint ?? "http://127.0.0.1:8081/v1/chat/completions"), model: String(f.model ?? "Qwen3-4B-Q8_0"), dataDir: resolve(String(f.data ?? ".")), runs: f.runs ? Number(f.runs) : 3, only: f.only ? String(f.only).split(",") : undefined, note: f.note ? String(f.note) : undefined });
                if (f.run)
                    saveSpeed(runDir, r);
                console.log(JSON.stringify(r.summary));
            }
            else if (sub === "run") {
                if (!f.data || !f.doc || !f.model)
                    throw new Error("usage: harness finetune run --data <dataset dir> --doc <manual.md> --model <base.gguf> [--run <dir>] [--target=0.8] [--rounds=8]");
                const data = resolve(String(f.data));
                const cfg = new ConfigStore(resolveHome(f.profile));
                const num = (k, d) => (f[k] !== undefined ? Number(f[k]) : d);
                // settings of the best round of an earlier run are the starting point, unless given on the command line
                let seed = {};
                if (f["from-lessons"]) {
                    try {
                        seed = JSON.parse(readFileSync(resolve(String(f["from-lessons"])), "utf8")).recommendations?.hyper ?? {};
                    }
                    catch { /* ignore */ }
                }
                const rank = num("rank", seed.rank ?? 16);
                const names = (k) => (f[k] ? String(f[k]).split(",").map((s) => s.trim()).filter(Boolean) : undefined);
                const guide = String(f.guide ?? resolve(String(f.doc)).split("/").pop().replace(/\.md$/i, ""));
                await runFinetune(cfg, {
                    runDir, model: resolve(String(f.model)), doc: resolve(String(f.doc)), guide,
                    train: join(data, "sft_train.jsonl"), valid: join(data, "sft_valid.jsonl"), verified: join(data, "qa_verified.jsonl"),
                    target: num("target", 0.8), maxRounds: num("rounds", 8),
                    hyper: { rank, alpha: num("alpha", seed.alpha ?? rank * 2), lr: num("lr", seed.lr ?? 2e-4), epochs: num("epochs", seed.epochs ?? 3), batch: num("batch", seed.batch ?? 4), layers: num("layers", seed.layers ?? 12), maxLen: num("maxlen", seed.maxLen ?? 768) },
                    port: num("port", 8082), threads: f.threads ? Number(f.threads) : undefined,
                    trainer: String(f.trainer ?? engineBin("rust_trainer", "RUST_TRAINER", join(home, "Documents/GitHub/Rust_Trainer/target/release/rust_trainer"))),
                    rieServer: String(f["rie-server"] ?? engineBin("rie-server", "RIE_SERVER", join(home, "Documents/GitHub/Rust_Interference_engine/target/release/rie-server"))),
                    agents: names("agents"), judges: names("judges"), fromPage: num("from", 5),
                    evalValid: num("eval-valid", 80), evalProbe: num("eval-probe", 30), evalMaxTokens: num("eval-tokens", 600), maxTrain: num("max-train", 0), augmentPerTopic: num("augment", 4),
                    baselineEndpoint: f.baseline === "none" ? undefined : String(f.baseline ?? "http://127.0.0.1:8081/v1/chat/completions"),
                    validGrounded: existsSync(join(data, "sft_valid_grounded.jsonl")) ? join(data, "sft_valid_grounded.jsonl") : undefined, evalOpen: num("eval-open", 40),
                    changedUnits: existsSync(join(data, "changed_units.json")) ? join(data, "changed_units.json") : undefined,
                    targetOn: f["target-on"] ?? (existsSync(join(data, "sft_valid_grounded.jsonl")) ? "both" : "closed"),
                    lessonsFrom: f["from-lessons"] ? resolve(String(f["from-lessons"])) : undefined,
                });
            }
            else if (sub === "varied-gen" || sub === "varied-score") {
                // finetune varied-gen --data <dataset dir> --run <dir> [--per=2] [--agents a,b]
                // finetune varied-score --run <dir> --endpoint <chat url> [--model Qwen3-4B-Q8_0] [--label moe] [--judges a,b] [--eval-tokens=600]
                const { genVaried, scoreVaried } = await import("../finetune/varied.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = (k) => (f[k] ? String(f[k]).split(",").map((s) => s.trim()).filter(Boolean) : undefined);
                const log = (s) => console.log(s);
                if (sub === "varied-gen") {
                    const n = await genVaried(cfg, { dataDir: resolve(String(f.data ?? ".")), runDir, perQuestion: f.per ? Number(f.per) : 2, agents: names("agents"), log });
                    console.log(`wrote ${n} varied questions to ${runDir}/varied_evalset.json`);
                }
                else {
                    const r = await scoreVaried(cfg, { runDir, endpoint: String(f.endpoint), model: String(f.model ?? "Qwen3-4B-Q8_0"), maxTokens: f["eval-tokens"] ? Number(f["eval-tokens"]) : 600, judges: names("judges") ?? names("agents"), label: f.label ? String(f.label) : undefined, log });
                    console.log(JSON.stringify({ stats: r.stats, weakest: r.chapters.slice(0, 5) }));
                }
            }
            else
                throw new Error("usage: harness finetune run|dashboard|status|bench|varied-gen|varied-score ...");
            return;
        }
        case "dataset": {
            // dataset qa <manual.md> --out <dir> [--agents a,b,c] [--passes=2] [--parallel=2] [--from=5] [--to=168] [--units=N] [--guide="..."]
            //             [--vocab] [--grounded=0.5] [--abstain=0.12] [--ground-chars=900] [--lessons <lessons.json>] [--dry-run]
            // dataset update <new manual.md> --base <previous dataset dir> --out <new dir> [--old-doc <old manual.md>] [same options]
            // dataset snapshot <manual.md> --out <dataset dir>      (record the sections of the manual a dataset was made from; no model calls)
            const sub = rest[0];
            if (sub === "ascs-proc") {
                // dataset ascs-proc --registry <registry.json> --docs a.md,b.md --out <dir> [--agents a,b]
                const { buildAscsProc } = await import("../dataset/ascsproc.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildAscsProc(cfg, { registry: resolve(String(f.registry)), docs: String(f.docs).split(",").map((s) => resolve(s.trim())), outDir: resolve(String(f.out)), agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "ascs-topic") {
                // dataset ascs-topic --registry r.json --apis a,b --ranges "file:from-to;file:from-to" --docs a.md,b.md --keyword hierarch --out dir [--agents a,b]
                const { buildAscsTopic } = await import("../dataset/ascstopic.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildAscsTopic(cfg, { registry: resolve(String(f.registry)), apis: String(f.apis).split(",").map((s) => s.trim()).filter(Boolean), ranges: f.ranges ? String(f.ranges).split(";").map((s) => s.trim()).filter(Boolean) : [], docs: f.docs ? String(f.docs).split(",").map((s) => resolve(s.trim())) : [], keyword: String(f.keyword), outDir: resolve(String(f.out)), agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "ascs-qa") {
                // dataset ascs-qa --registry <registry.json> --out <dir> [--sequences=320] [--pairs=160] [--agents a,b]
                const { buildAscsQA } = await import("../dataset/ascsqa.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildAscsQA(cfg, { registry: resolve(String(f.registry)), outDir: resolve(String(f.out)), sequences: f.sequences ? Number(f.sequences) : 320, pairs: f.pairs ? Number(f.pairs) : 160, agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "params-qa") {
                // dataset params-qa --registry <registry.json> --out <dir> [--scenarios=300] [--guide "Administrators User Guide"] [--agents a,b]
                const { buildParamQA } = await import("../dataset/paramsqa.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildParamQA(cfg, { registry: resolve(String(f.registry)), outDir: resolve(String(f.out)), guide: String(f.guide ?? "Administrators User Guide"), scenarios: f.scenarios ? Number(f.scenarios) : 300, agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "params") {
                // dataset params <guide.md> --out <dir> [--start "^Configuration Parameters \\(A"] [--extra a.md,b.md] [--chunk=110] [--agents a,b]
                const { buildRegistry } = await import("../dataset/params.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildRegistry(cfg, { doc: resolve(String(rest[1])), extraDocs: f.extra ? String(f.extra).split(",").map((s) => resolve(s.trim())) : [], outDir: resolve(String(f.out)), startPattern: String(f.start ?? "^\\s*\\d*\\s*Configuration Parameters \\(A"), chunk: f.chunk ? Number(f.chunk) : 110, agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "build-related") {
                // dataset build-related <manual.md> --out <dir> [--guide "Name"] [--angles=4] [--eval-per-unit=2] [--qwen-cap=12000] [--small-cap=6000] [--agents a,b]
                const { buildRelated } = await import("../dataset/facts.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await buildRelated(cfg, { doc: resolve(String(rest[1])), outDir: resolve(String(f.out)), guide: String(f.guide ?? "Manual"), angles: f.angles ? Number(f.angles) : 4, evalPerUnit: f["eval-per-unit"] ? Number(f["eval-per-unit"]) : 2, qwenCap: f["qwen-cap"] ? Number(f["qwen-cap"]) : 12000, smallCap: f["small-cap"] ? Number(f["small-cap"]) : 6000, from: f.from ? Number(f.from) : 5, agents: names, log: (s) => console.log(s) });
                console.log(JSON.stringify(r));
                return;
            }
            if (sub === "enrich") {
                // dataset enrich --data <dataset dir> --out <new dir> [--wordings=2] [--atomic-min=300] [--atomic=3] [--agents a,b]
                const { enrich } = await import("../dataset/enrich.js");
                const cfg = new ConfigStore(resolveHome(f.profile));
                const names = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
                const r = await enrich(cfg, { dataDir: resolve(String(f.data)), outDir: resolve(String(f.out)), wordings: f.wordings ? Number(f.wordings) : 2, atomicMinChars: f["atomic-min"] ? Number(f["atomic-min"]) : 300, atomicPer: f.atomic ? Number(f.atomic) : 3, agents: names, log: (s) => console.log(s) });
                console.log(`enriched dataset: ${r.train} training rows (+${r.wordings} wordings, +${r.atomic} single-fact) in ${resolve(String(f.out))}`);
                return;
            }
            if (!["qa", "update", "snapshot"].includes(sub ?? "") || !rest[1])
                throw new Error("usage: harness dataset qa|update|snapshot <manual.md> --out <dir> [--base <dir>] [--vocab] [--grounded=0.5] ...");
            const cfg = new ConfigStore(resolveHome(f.profile));
            const doc = resolve(rest[1]);
            const name = String(f.guide ?? doc.split("/").pop().replace(/\.md$/i, ""));
            const agents = f.agents ? String(f.agents).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
            const num = (k) => (f[k] !== undefined ? Number(f[k]) : undefined);
            const common = { guideName: name, docName: name, agents, parallelPerAgent: num("parallel"), from: num("from"), noSystemRatio: num("no-system"), lessons: f.lessons ? resolve(String(f.lessons)) : undefined, dryRun: !!f.dryRun, vocab: !!f.vocab, grounded: num("grounded"), abstain: num("abstain"), groundChars: num("ground-chars") };
            if (sub === "snapshot") {
                const { snapshotDataset } = await import("../dataset/update.js");
                console.log(JSON.stringify(snapshotDataset(doc, resolve(String(f.out ?? "dataset-out")), name, num("from"))));
            }
            else if (sub === "update") {
                if (!f.base)
                    throw new Error("usage: harness dataset update <new manual.md> --base <previous dataset dir> --out <new dir> [--old-doc <old manual.md>]");
                const { runQaUpdate } = await import("../dataset/update.js");
                const r = await runQaUpdate(cfg, { ...common, newDoc: doc, baseDir: resolve(String(f.base)), outDir: resolve(String(f.out ?? "dataset-updated")), oldDoc: f["old-doc"] ? resolve(String(f["old-doc"])) : undefined, passesNew: num("passes") });
                console.log(JSON.stringify(r));
            }
            else {
                const { runQaDataset } = await import("../dataset/qa.js");
                const r = await runQaDataset(cfg, { ...common, doc, outDir: resolve(String(f.out ?? "dataset-out")), passes: num("passes"), to: num("to"), units: num("units") });
                console.log(JSON.stringify(r));
            }
            return;
        }
        case "batch": {
            const rt = await makeRuntime(f);
            const out = f.out ?? "trajectories.jsonl";
            const r = await runBatch(rt, rest[0], out, { concurrency: Number(f.concurrency) || 4, approvalMode: f.yolo ? "yolo" : "deny", onProgress: (d, t) => process.stderr.write(`\r${d}/${t}`) });
            console.log(`\n${r.ok} ok, ${r.failed} failed → ${out}`);
            await rt.shutdown();
            return;
        }
        case "sessions": {
            const rt = await makeRuntime(f, { mcp: false });
            const [sub = "list", id] = rest;
            if (sub === "list")
                for (const s of rt.db.listSessions({ limit: 30 }))
                    console.log(`${s.id}  ${new Date(s.updated_at).toLocaleString()}  [${s.source}] ${s.title}`);
            else if (sub === "show")
                for (const m of rt.db.getMessages(id))
                    console.log(`${m.role === "user" ? green("you") : m.role === "assistant" ? magenta("agent") : gray(m.role)}: ${(m.content ?? (m.tool_calls ?? []).map((t) => `${t.name}(${t.arguments})`).join(" ")).slice(0, 2000)}\n`);
            else if (sub === "export")
                console.log(exportSession(rt, id, (f.format ?? "md"), f.out));
            else if (sub === "rm") {
                rt.db.deleteSession(id);
                console.log("deleted");
            }
            await rt.shutdown();
            return;
        }
        case "skills": {
            const rt = await makeRuntime(f, { mcp: false });
            if (rest[0] === "show")
                console.log(rt.skills.view(rest[1]));
            else
                for (const s of rt.skills.list())
                    console.log(`${cyan(s.name.padEnd(28))} ${gray(`[${s.category}/${s.source}]`)} ${s.description.slice(0, 100)}`);
            await rt.shutdown();
            return;
        }
        case "memory": {
            const rt = await makeRuntime(f, { mcp: false });
            console.log(rt.memory.snapshot() || "(empty)");
            await rt.shutdown();
            return;
        }
        case "insights": {
            const rt = await makeRuntime(f, { mcp: false });
            console.log(insights(rt, Number(f.days) || 7));
            await rt.shutdown();
            return;
        }
        case "pairing": {
            const rt = await makeRuntime(f, { mcp: false });
            if (rest[0] === "approve")
                console.log(approvePairing(rt, rest[1] ?? ""));
            else {
                const l = rt.db.listRecords("pairing");
                console.log(l.map((p) => `${p.code}  ${p.platform}  ${p.userName} (${p.userId})  ${new Date(p.at).toLocaleString()}`).join("\n") || "no pending pairing requests");
            }
            await rt.shutdown();
            return;
        }
        case "logs": {
            const home = resolveHome(f.profile);
            const file = join(home, "logs", f.errors ? "errors.log" : "agent.log");
            if (!existsSync(file)) {
                console.log("(no logs yet)");
                return;
            }
            const text = readFileSync(file, "utf8").split("\n");
            console.log(text.slice(-80).join("\n"));
            if (f.follow) {
                let pos = statSync(file).size;
                watch(file, () => {
                    const size = statSync(file).size;
                    if (size < pos)
                        pos = 0;
                    const fd = openSync(file, "r");
                    const buf = Buffer.alloc(size - pos);
                    readSync(fd, buf, 0, buf.length, pos);
                    closeSync(fd);
                    pos = size;
                    process.stdout.write(buf.toString());
                });
                await new Promise(() => undefined);
            }
            return;
        }
        case "version":
            console.log(VERSION);
            return;
        default:
            return oneShot(f, cmd.join(" "));
    }
}
