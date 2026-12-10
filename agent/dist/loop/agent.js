/**
 * The agent turn loop: call the model, execute tool calls, feed results back,
 * repeat until the model answers without tools, the iteration budget runs out,
 * or the user interrupts. Strict role alternation is preserved at all times.
 */
import { excerptBlock } from "../rag/index.js";
import { mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { GENERATED_MEDIA, isTextFile } from "../util/media.js";
import { isAbsolute, join, relative, resolve } from "node:path";
import { ProviderError } from "../providers/types.js";
import { parseToolArgs } from "../util/jsonrepair.js";
import { errMsg, isAbort, truncateMiddle } from "../util/misc.js";
import { redactToolOutput } from "../util/redact.js";
import { log } from "../util/log.js";
import { compressSession, estimateMessages } from "./compression.js";
import { progressProbes, sessionInboxes } from "./autonomy.js";
import { compactSchemas, planTools, selectionActive } from "./toolselect.js";
import { collapseRepeats, sameReply } from "./repeats.js";
import { effortOf, PLAN_NOTE, readOnlyBlock, takeShellContext } from "../runtime/modes.js";
function callKey(c) { return `${c.name}:${c.arguments}`; }
const LOOP_WINDOW = 12;
const SEARCH_VERBS = /^(grep|egrep|rg|ag|cat|head|tail|less|more|nl|sed|awk|wc|find)$/;
const HOME = process.env.HOME ?? "~";
/**
 * A shell command split into simple commands at && || ; | (outside quotes), each a list of words. A word that was
 * quoted starts with a double quote, so callers can tell a pattern or literal from a path.
 */
export function shellCommands(s) {
    const cmds = [[]];
    let word = "", q = "", inWord = false, quoted = false;
    const endWord = () => { if (inWord)
        cmds[cmds.length - 1].push(quoted ? `"${word}` : word); word = ""; inWord = false; quoted = false; };
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (q) {
            if (ch === "\\" && q === '"' && i + 1 < s.length) {
                word += s[++i];
                continue;
            }
            if (ch === q)
                q = "";
            else
                word += ch;
            continue;
        }
        if (ch === '"' || ch === "'") {
            q = ch;
            if (!inWord)
                quoted = true;
            inWord = true;
            continue;
        }
        if (/\s/.test(ch)) {
            endWord();
            continue;
        }
        if (ch === "&" || ch === "|" || ch === ";") {
            endWord();
            if (s[i + 1] === ch)
                i++;
            cmds.push([]);
            continue;
        }
        word += ch;
        inWord = true;
    }
    endWord();
    return cmds.filter((c) => c.length);
}
const RECURSIVE_VERBS = /^(find|rg|ag|tree|du|locate|mdfind)$/;
/**
 * Folder-wide searches outside the project (grep -r ~/Documents, find /Users/…): the folders a terminal command searches
 * recursively that lie outside root. Unattended workers searching the whole disk waste hours and slow the model's own reads.
 */
export function outsideSearches(command, root, cwd = root) {
    const base = resolve(root);
    const inside = (p) => p === base || p.startsWith(base + "/");
    const out = [];
    let dir = cwd;
    for (const words of shellCommands(command)) {
        if (words[0] === "cd" && words[1]) {
            dir = resolve(dir, words[1].replace(/^~(?=\/|$)/, HOME));
            continue;
        }
        const verb = words[0];
        const recursive = RECURSIVE_VERBS.test(verb) || (/^(grep|egrep|ls)$/.test(verb) && words.some((w) => /^-[a-zA-Z]*[rR]/.test(w) || w === "--recursive"));
        if (!recursive)
            continue;
        // grep's first non-option word is the pattern (unless -e gives it); find/ls/tree take only paths
        let rest = words.slice(1).filter((w) => !w.startsWith("-"));
        if (/^(grep|egrep|rg|ag)$/.test(verb) && !words.includes("-e"))
            rest = rest.slice(1);
        const paths = rest.filter((w) => !w.startsWith('"'));
        if (!paths.length && !inside(resolve(dir)))
            out.push(resolve(dir));
        for (const w of paths) {
            const p = resolve(dir, w.replace(/^~(?=\/|$)/, HOME));
            let isDir = false;
            try {
                isDir = statSync(p).isDirectory();
            }
            catch { /* not a folder */ }
            if (isDir && !inside(p))
                out.push(p);
        }
    }
    return out;
}
/**
 * The existing files a tool call searches or reads (grep/cat/sed/find… in a terminal command, read_file, search_files),
 * or, for write_file/patch, the file it writes. Running a script (python3 x.py, node x.js) is neither.
 */
export function searchedFiles(c, cwd) {
    let a;
    try {
        a = JSON.parse(c.arguments || "{}");
    }
    catch {
        return { searched: [] };
    }
    const isFile = (p) => { try {
        return statSync(p).isFile();
    }
    catch {
        return false;
    } };
    if (c.name === "write_file" || c.name === "patch")
        return { searched: [], written: typeof a.path === "string" ? [resolve(cwd, a.path)] : [] };
    if (c.name === "read_file") {
        // paging forward through a file (offset 1, 30, 81 …) reads new parts: it is not a repeat. Only a page read again counts.
        const p = typeof a.path === "string" ? resolve(cwd, a.path) : "";
        return { searched: p && isFile(p) ? [`${p}#page${Number(a.offset) || 1}`] : [] };
    }
    if (c.name === "search_files") {
        const p = typeof a.path === "string" ? resolve(cwd, a.path) : "";
        return { searched: p && isFile(p) ? [p] : [] };
    }
    if (c.name !== "terminal" || typeof a.command !== "string")
        return { searched: [] };
    const out = new Set();
    let dir = cwd;
    for (const words of shellCommands(a.command)) {
        if (words[0] === "cd" && words[1]) {
            dir = resolve(dir, words[1].replace(/^~(?=\/)/, process.env.HOME ?? "~"));
            continue;
        }
        if (!SEARCH_VERBS.test(words[0]))
            continue;
        for (const w of words.slice(1)) {
            if (w.startsWith("-") || w.startsWith('"'))
                continue;
            const p = resolve(dir, w.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
            if (isFile(p))
                out.add(p);
        }
    }
    return { searched: [...out] };
}
/**
 * Does a tool call read or search the spec file — directly (cat/sed/grep/read_file on it) or with a recursive search over
 * a folder that holds it (grep -rn … . from the project root)?
 */
export function specTouched(c, cwd, specFile) {
    // compare real paths: on macOS /var/… and /private/var/… (or a symlinked project folder) name the same file
    const real = (p) => { try {
        return realpathSync(p);
    }
    catch {
        return resolve(p);
    } };
    const spec = real(specFile);
    if (searchedFiles(c, cwd).searched.some((k) => real(k.replace(/#page\d+$/, "")) === spec))
        return true;
    if (c.name !== "terminal")
        return false;
    let cmd = "";
    try {
        cmd = String(JSON.parse(c.arguments || "{}").command ?? "");
    }
    catch {
        return false;
    }
    let dir = cwd;
    for (const words of shellCommands(cmd)) {
        if (words[0] === "cd" && words[1]) {
            dir = resolve(dir, words[1].replace(/^~(?=\/|$)/, HOME));
            continue;
        }
        const recursive = RECURSIVE_VERBS.test(words[0]) || (/^(grep|egrep)$/.test(words[0]) && words.some((w) => /^-[a-zA-Z]*[rR]/.test(w)));
        if (!recursive)
            continue;
        let rest = words.slice(1).filter((w) => !w.startsWith("-"));
        if (/^(grep|egrep|rg|ag)$/.test(words[0]) && !words.includes("-e"))
            rest = rest.slice(1);
        const paths = rest.filter((w) => !w.startsWith('"')).map((w) => real(resolve(dir, w)));
        for (const p of paths.length ? paths : [real(resolve(dir))])
            if (spec === p || spec.startsWith(p + "/"))
                return true;
    }
    return false;
}
/** The tools left when the write-nudge escalates and reading is switched off. */
export const WRITE_TOOLS = new Set(["write_file", "patch", "kanban"]);
/**
 * max_tokens for one model call: whatever the context window has left after the prompt (minus a 5% margin for
 * estimate error), capped by `model.max_output_tokens` when it is > 0 (0 = auto, limited only by the context) and by
 * the provider's own output ceiling. Never below 512, so a nearly full window still gets a usable reply.
 */
export function outputBudget(contextWindow, promptTokens, cap, ceiling) {
    const room = contextWindow - promptTokens - Math.max(256, Math.round(contextWindow * 0.05));
    let n = cap > 0 ? Math.min(cap, room) : room;
    if (ceiling)
        n = Math.min(n, ceiling);
    return Math.max(512, n);
}
/** Stall timer per session (stall_minutes): last progress signature and when it last changed. */
const stallState = new Map();
export async function runTurn(rt, o) {
    const sid = o.sessionId;
    const session = rt.ensureSystemPrompt(sid);
    const emit = (ev) => rt.emitEvent(sid, ev);
    const usage = { input: 0, output: 0 };
    const result = { final: "", iterations: 0, toolCalls: 0, toolNames: [], interrupted: false, usage };
    const maxIter = o.maxIterations ?? rt.cfg.data.agent.max_iterations;
    const budget = o.budget ?? { remaining: maxIter };
    // the reply that answered the previous message: a new request answered with the same text means the model
    // copied it instead of responding (common once a long reply sits in history several times)
    const source = String(o.userMeta?.source ?? "user");
    // replies to earlier requests (skipping placeholders like "(interrupted)"): a new request answered with one of them
    // means the model is replaying an old turn instead of responding
    const priorReplies = o.userText !== null && !o.depth && !["goal", "loop", "heartbeat"].includes(source)
        ? rt.db.getMessages(sid).filter((m) => m.role === "assistant" && (m.content ?? "").length >= 120 && !m.meta?.compression_ack && !m.meta?.interrupted && !m.meta?.repeat_discarded).slice(-6).map((m) => m.content)
        : [];
    const replaysOld = (text) => priorReplies.some((p) => sameReply(p, text));
    let repeatNudged = false, staleWarned = false;
    // texts already shown to the user in this turn: a step that repeats one is hidden (small models re-send their summary with every tool call)
    const shownTexts = [];
    const alreadyShown = (t) => shownTexts.some((x) => sameReply(x, t));
    // ── user message ────────────────────────────────────────────────
    if (o.userText !== null) {
        // output of `!cmd` the user ran since the last message goes in front of it
        let text = (o.depth ? "" : takeShellContext(rt, sid)) + o.userText;
        if (!o.depth && rt.db.getSession(sid)?.meta?.plan_mode)
            text += `\n\n${PLAN_NOTE}`;
        const userTurns = rt.db.getMessages(sid).filter((m) => m.role === "user").length;
        const every = rt.cfg.data.agent.memory_nudge_every;
        if (every > 0 && userTurns > 0 && userTurns % every === 0 && !o.depth) {
            text += "\n\n(Reminder: if you've learned durable facts about the user or environment, save them with the memory tool.)";
        }
        // tool planner: on small windows the model sees a compact core and loads the tools each task needs
        if (!o.noTools && !o.depth && !o.allowedTools && !["goal", "loop", "heartbeat"].includes(source)) {
            rt.activeTools(sid); // first use decides whether this chat needs the planner
            if (selectionActive(rt, sid) && text.trim().length >= 12 && !text.trim().startsWith("/")) {
                emit({ type: "status", text: "Planning which tools this task needs…" });
                const p = await planTools(rt, sid, o.userText, o.signal);
                if (p.note) {
                    text += `\n\n${p.note}`;
                    emit({ type: "status", text: p.added.length ? `Loaded tools: ${p.added.join(", ")}` : "Planner: no new tools needed" });
                }
            }
        }
        rt.db.addMessage(sid, { role: "user", content: text, meta: { ...(o.images?.length ? { images: o.images } : {}), ...o.userMeta } });
    }
    const tools = o.noTools ? [] : rt.activeTools(sid, o.allowedTools);
    const schemas = selectionActive(rt, sid) ? compactSchemas(rt.tools.schemas(tools)) : rt.tools.schemas(tools);
    const provider = rt.providerFor(sid);
    // context_window: auto — learn the endpoint's real window before the first budget decision (cached after the first time)
    await provider.ensureContext?.().catch(() => 0);
    const maxOut = rt.cfg.data.agent.tool_profile === "slm" ? Math.min(rt.cfg.data.agent.max_tool_output_chars, 4000) : rt.cfg.data.agent.max_tool_output_chars;
    const lastOut = new Map(); // callKey -> output of its previous run (to spot repeated successes)
    const recent = []; // recent tool-call keys (window LOOP_WINDOW)
    const recentTexts = []; // recent assistant texts that came with tool calls
    let textRepeats = 0;
    // read-without-act guard: small models often re-read files they were about to fix (and re-read them again
    // after context compression) without ever editing. Track reads/writes per path for this turn.
    const fileReads = new Map();
    // absolute, so "specs/a.md" and "/proj/specs/a.md" count as the same file
    const baseDir = rt.db.getSession(sid)?.cwd || process.cwd();
    const pathOf = (c) => {
        try {
            const a = JSON.parse(c.arguments || "{}");
            return typeof a.path === "string" ? (isAbsolute(a.path) ? a.path : resolve(baseDir, a.path)) : null;
        }
        catch {
            return null;
        }
    };
    // write-nudge: tool steps in a row that changed no file (reads, listings, searches)
    const nudgeAfter = Number(rt.cfg.data.agent.write_nudge_after ?? 0);
    let noWriteSteps = 0;
    // after three ignored nudges the harness switches reading off: the model only gets the writing tools until it writes
    const WRITE_ONLY_AFTER = nudgeAfter > 0 ? nudgeAfter * 3 : Infinity;
    let writeOnlyNoted = false;
    // the same switch by the clock: on a slow local model 12 steps can take an hour (US01526: 11 reading steps in 55 minutes,
    // no file written). A card session whose card files see no real write for agent.write_only_after_minutes (default 20)
    // goes write-only too. 0 turns it off.
    const writeOnlyMinutes = Number(rt.cfg.data.agent.write_only_after_minutes ?? 20);
    let lastRealWriteAt = Date.now();
    let repeatEscalated = false; // a repeated call first switches reading off; only a repeat after that ends the turn
    let refusedInRow = 0;
    // stall watchdog (kanban): the card's check result, probed after writes and every few minutes; no change for
    // stall_minutes ends the attempt instead of letting it run to the time cap
    const stallMs = Number(rt.db.getSession(sid)?.meta?.stall_minutes ?? 0) * 60_000;
    // kept per session, not per turn: a goal run continues in new turns, and a stall timer that restarted with each turn
    // never reached stall_minutes (DineFlow US0451 re-listed the same folders for 80 minutes across turns)
    const st0 = stallState.get(sid) ?? { at: Date.now() };
    stallState.set(sid, st0);
    let lastSig = st0.sig, lastChangeAt = st0.at, lastProbeAt = 0; // reading-switched-off refusals in a row (the model keeps asking to read instead of writing)
    let writeOnlyByClock = 0; // minutes, when the clock (not the step count) switched reading off
    let cardMtimes = ""; // sizes and times of the card's files after the last step
    const cardFilesChanged = (files, cwd) => {
        const now = files.map((f) => { try {
            const s = statSync(resolve(cwd, f));
            return `${s.size}:${s.mtimeMs}`;
        }
        catch {
            return "-";
        } }).join("|");
        const changed = cardMtimes !== "" && now !== cardMtimes;
        cardMtimes = now;
        return changed;
    };
    const WRITE_ONLY_NOTE = (n) => `[Harness note: ${writeOnlyByClock ? `${writeOnlyByClock} minutes without writing any of this card's files` : `${n} steps in a row without writing anything, after three reminders`}. Reading is switched off now: ` +
        `only write_file, patch and kanban work until you write a file. Write the file(s) this task needs from what you already know. ` +
        `If a fact is truly missing, put a clearly marked placeholder (TODO_OWNER: …) in the file and comment on the ticket with the kanban tool, then go on.]`;
    // repeated searches: how often each file was searched or read in this turn. Unlike the write-nudge this does not reset
    // when the model writes some other file, so "write a little, then grep the same spec again" is still caught.
    const searchHits = new Map();
    const SEARCH_NOTE_AT = nudgeAfter > 0 ? 4 : Infinity, SEARCH_STOP_AT = nudgeAfter > 0 ? 6 : Infinity;
    const WRITES = /(^|[;&|]\s*)(git (commit|add|mv|rm)|mkdir|cp |mv |touch |tee |rm )|[^2&]>{1,2}\s*[^&\s]/;
    const READ_CMD = /^\s*(cat|head|tail|less|more|nl|sed -n)\s+(-\S+\s+)*("?)([^\s"|;&>]+)\3\s*$/;
    let compressedThisTurn = 0;
    let computeRetries = 0;
    let badToolCalls = 0;
    let tokenCalib = 1, lastRawEstimate = 0, lastCompressAt = -99, overflowRetries = 0;
    let emptyRetries = 0;
    const ctxBase = (callId, name) => ({
        rt, session, toolCallId: callId, depth: o.depth ?? 0, allowedTools: o.allowedTools, budget, maxOutputChars: maxOut,
        get cwd() { return rt.sessionCwd(sid); },
        setCwd: (p) => rt.setSessionCwd(sid, p),
        signal: o.signal,
        progress: (text) => emit({ type: "tool_output", id: callId, name, text }),
        requestApproval: (req) => rt.approvals.check({ ...req, sessionId: sid }, { headlessMode: o.headlessApproval }),
        clarify: o.clarify ?? ((q, ch) => rt.askClarify(sid, q, ch)),
    });
    const execOne = async (call) => {
        const tool = rt.tools.resolveName(call.name, tools) ?? (o.allowedTools ? undefined : rt.tools.resolveName(call.name, rt.tools.discoverable(rt, tools)));
        const started = Date.now();
        if (!tool) {
            const msg = `error: unknown tool "${call.name}". Available tools: ${tools.map((t) => t.name).join(", ")}. Use tool_search to find others.`;
            emit({ type: "tool_end", id: call.id, name: call.name, ok: false, result: msg, ms: 0 });
            return msg;
        }
        // name the files the card still needs, so the model has a concrete first write instead of asking to look around again.
        // A video, image or PDF the card lists is MADE by running a command (recorder, renderer): it is never a write_file job.
        // (DineFlow US0462, 2026-12-05: told "write …mp4 now with write_file", the model wrote a 382-byte text file as the video,
        // and the terminal it needed to record was switched off with the reading tools.)
        const pendingCardFiles = () => {
            const cardFiles = Array.isArray(rt.db.getSession(sid)?.meta?.card_files) ? rt.db.getSession(sid).meta.card_files : [];
            const cwdNow = rt.sessionCwd(sid);
            const todo = cardFiles.filter((f) => { try {
                const p = resolve(cwdNow, f);
                return !statSync(p).isFile() || (GENERATED_MEDIA.test(f) && isTextFile(p));
            }
            catch {
                return true;
            } });
            return { text: todo.filter((f) => !GENERATED_MEDIA.test(f)), made: todo.filter((f) => GENERATED_MEDIA.test(f)) };
        };
        const runsAllowed = (name) => {
            if (name !== "terminal" && name !== "process_manage")
                return false;
            const p = pendingCardFiles();
            return p.made.length > 0 && p.text.length === 0; // only made files left: running is the work
        };
        if (noWriteSteps >= WRITE_ONLY_AFTER && !WRITE_TOOLS.has(tool.name) && !runsAllowed(tool.name)) {
            refusedInRow++;
            const { text: todo, made } = pendingCardFiles();
            const msg = `error: reading is switched off until you write a file (${noWriteSteps} steps without writing). ` +
                (todo.length ? `This card still needs: ${todo.join(", ")}. Write ${todo[0]} now with write_file — a short, honest first version from what you already know (TODO_OWNER for anything truly unknown); you can improve it after. ` : "Use write_file or patch now. ") +
                (made.length ? `${made.join(", ")} ${made.length > 1 ? "are" : "is"} made by running the command that produces it (terminal), never with write_file; once the text files are written, the terminal works again for that. ` : "") +
                "Or use the kanban tool to comment on the ticket what is missing.";
            emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: msg, ms: 0 });
            return msg;
        }
        let args;
        try {
            args = parseToolArgs(call.arguments, tool.parameters);
        }
        catch (e) {
            const msg = `error: ${errMsg(e)}. Send arguments as a JSON object matching: ${JSON.stringify(tool.parameters?.properties ?? {}).slice(0, 600)}`;
            emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: msg, ms: 0 });
            return msg;
        }
        const missing = (tool.parameters?.required ?? []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
        if (missing.length) {
            const msg = `error: missing required argument(s): ${missing.join(", ")}`;
            emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: msg, ms: 0 });
            return msg;
        }
        // a card whose spec facts are already in its prompt may open the spec only a few times (session meta spec_read_budget)
        const sm = rt.db.getSession(sid)?.meta ?? {};
        if (session.source === "kanban" && typeof sm.spec_file === "string" && specTouched(call, rt.sessionCwd(sid), sm.spec_file)) {
            // counted under its own key: other code rewrites the session meta from older copies during a turn
            const used = Number(rt.db.getMeta(`spec_reads:${sid}`) ?? 0) + 1, budget = Number(sm.spec_read_budget ?? 2);
            rt.db.setMeta(`spec_reads:${sid}`, used);
            if (used > budget) {
                const facts = /FACTS FROM THE SPEC[^\n]*\n((?:- .*\n?)+)/.exec(rt.db.getMessages(sid).find((m) => m.role === "user")?.content ?? "")?.[1]?.trim()
                    ?? (rt.db.getMessages(sid).find((m) => m.content?.includes("FACTS FROM THE SPEC"))?.content ?? "").split("FACTS FROM THE SPEC")[1]?.split("\n\n")[0] ?? "";
                const msg = `error: not run — this card may open the spec ${budget} times and that is used up. The facts it needs are in your card:\n${facts}\n` +
                    `Write the files now from those facts and the files already built. If something truly is not there, put a TODO_OWNER placeholder and comment on the ticket.`;
                emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: msg, ms: 0 });
                return msg;
            }
        }
        // unattended board workers: no folder-wide searches outside the project (they took hours and slowed the model's disk reads)
        if (tool.name === "terminal" && session.source === "kanban" && typeof args.command === "string") {
            const root = rt.db.getSession(sid)?.cwd || rt.sessionCwd(sid);
            const far = outsideSearches(args.command, root, rt.sessionCwd(sid));
            if (far.length) {
                const msg = `error: not run — this searches folders outside the project (${far.slice(0, 3).join(", ")}). Search only inside ${root}: ` +
                    `what this card needs is in the card, its spec and the project files. If something is not there, it is not on this computer; write from what you have and comment on the ticket.`;
                emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: msg, ms: 0 });
                return msg;
            }
        }
        emit({ type: "tool_start", id: call.id, name: tool.name, args });
        const hookBlock = readOnlyBlock(rt, sid, tool.name, args) ?? await rt.hooks.preTool(sid, tool.name, args);
        if (hookBlock) {
            emit({ type: "tool_end", id: call.id, name: tool.name, ok: false, result: hookBlock, ms: 0 });
            return hookBlock;
        }
        let out, ok = true;
        // unattended runs: a script (terminal / execute_code) must not wipe project files the file tools would protect
        const guardCwd = rt.sessionCwd(sid); // the command may cd elsewhere: compare the folder it started in
        const scriptGuard = session.source === "pipeline" && (tool.name === "terminal" || tool.name === "execute_code")
            ? rt.checkpoints.take(guardCwd, `before ${tool.name} (pipeline)`) : null;
        try {
            const r = await tool.handler(args, ctxBase(call.id, tool.name));
            out = typeof r === "string" ? r : r.content;
            if (scriptGuard && !scriptGuard.startsWith("file-"))
                out += restoreShrunk(rt, guardCwd, scriptGuard);
        }
        catch (e) {
            ok = false;
            out = isAbort(e) ? "[interrupted by user]" : `error: ${errMsg(e)}`;
            if (!isAbort(e))
                log.warn(`tool ${tool.name} failed: ${errMsg(e)}`);
        }
        if (out === undefined || out === null)
            out = "(no output)";
        if (rt.cfg.data.security.redact_tool_output)
            out = redactToolOutput(out, rt.cfg.allSecretValues());
        if (out.length > maxOut) {
            const dir = join(rt.home, "spill");
            mkdirSync(dir, { recursive: true });
            const file = join(dir, `${sid}-${call.id.replace(/[^a-zA-Z0-9_-]/g, "")}.txt`);
            writeFileSync(file, out);
            out = truncateMiddle(out, maxOut, `full output saved to ${file} — read it with read_file offset/limit or search_files`);
        }
        await rt.hooks.postTool(sid, tool.name, args, out);
        emit({ type: "tool_end", id: call.id, name: tool.name, ok, result: out.slice(0, 4000), ms: Date.now() - started });
        result.toolNames.push(tool.name);
        return out;
    };
    try {
        for (;;) {
            if (o.signal.aborted)
                throw Object.assign(new Error("interrupted"), { name: "AbortError" });
            if (result.iterations >= maxIter || budget.remaining <= 0) {
                result.budgetExhausted = true;
                break;
            }
            const deadline = Number(rt.db.getSession(sid)?.meta?.deadline ?? 0);
            if (deadline && Date.now() > deadline) {
                emit({ type: "status", text: "Time budget for this attempt used — stopping" });
                result.budgetExhausted = true;
                result.final = "(Stopped: the time budget for this attempt was used up before the work was finished.)";
                rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { deadline_stopped: true } });
                break;
            }
            let history = rt.db.getMessages(sid);
            // preflight compression
            // compress whenever needed, but not again within 3 model calls of the previous compression
            if (rt.cfg.data.compression.enabled && result.iterations - lastCompressAt >= 3) {
                const sys = rt.db.getSession(sid)?.system_prompt ?? "";
                const raw = estimateMessages(history) + Math.ceil(sys.length / 4) + Math.ceil(JSON.stringify(schemas).length / 4);
                // chars/4 under-counts code/CSS/HTML; scale by what the server actually reported last call
                const est = Math.round(raw * tokenCalib);
                if (est > provider.contextWindow * rt.cfg.data.compression.threshold) {
                    emit({ type: "status", text: "Compressing context…" });
                    const r = await compressSession(rt, sid, { signal: o.signal, reason: "context window pressure" });
                    compressedThisTurn++;
                    lastCompressAt = result.iterations;
                    if (r.ok) {
                        emit({ type: "compressed", text: r.note });
                        history = rt.db.getMessages(sid);
                    }
                }
            }
            result.iterations++;
            budget.remaining--;
            const messages = [{ role: "system", content: rt.db.getSession(sid)?.system_prompt ?? "" }, ...collapseRepeats(history)];
            if (session.meta?.mode === "rag" || rt.db.getSession(sid)?.meta?.mode === "rag") {
                // RAG bot: the retrieved excerpts are put in front of the latest question for this call only (the chat keeps the plain question)
                const li = messages.map((m) => m.role).lastIndexOf("user");
                const q = li >= 0 ? messages[li].content : null;
                if (typeof q === "string")
                    messages[li] = { ...messages[li], content: `${excerptBlock(rt.rag, q)}\n\nQuestion: ${q}` };
            }
            lastRawEstimate = estimateMessages(messages) + Math.ceil(JSON.stringify(schemas).length / 4);
            // write-only mode refuses reading tools in execOne but keeps offering the SAME tool list: the list sits at the start
            // of the prompt, so changing it would throw away the server's prompt cache and make it re-read the whole conversation
            const writeOnly = noWriteSteps >= WRITE_ONLY_AFTER && schemas.some((s) => WRITE_TOOLS.has(s.name));
            const callSchemas = schemas;
            if (writeOnly)
                emit({ type: "status", text: `Reading switched off after ${noWriteSteps} steps without writing` });
            const mc = rt.cfg.data.model;
            const maxTokens = outputBudget(provider.contextWindow, Math.round(lastRawEstimate * tokenCalib), mc.max_output_tokens ?? 4096, mc.provider === "anthropic" ? 32000 : undefined);
            await rt.hooks.emit("pre_llm_call", { sessionId: sid, iteration: result.iterations });
            let resp;
            try {
                resp = await provider.chat({
                    messages, tools: callSchemas.length ? callSchemas : undefined, signal: o.signal, maxTokens, effort: effortOf(rt, sid), conversation: sid, tier: rt.db.getSession(sid)?.meta?.router_tier, prefer: rt.db.getSession(sid)?.meta?.router_prefer,
                    onToken: (t) => emit({ type: "token", text: t }),
                    onReasoning: (t) => emit({ type: "reasoning", text: t }),
                    stream: rt.cfg.data.agent.stream,
                });
            }
            catch (e) {
                if (e instanceof ProviderError && e.kind === "bad_tool_call" && badToolCalls++ < 3) {
                    // tell the model what went wrong instead of ending the turn (small models often break JSON
                    // escaping in long file contents, e.g. unescaped double quotes)
                    const col = Number(/column (\d+)/.exec(e.message)?.[1] ?? 0);
                    const hint = col > 2500
                        ? `the call was too long (${col} characters) and was cut off before it finished — do NOT resend it whole; change the file in several small patch calls (one rule or block each)`
                        : /missing closing quote|invalid string|unexpected end/i.test(e.message)
                            ? "the arguments were cut off or contained an unescaped double quote"
                            : "the arguments were not valid JSON";
                    emit({ type: "status", text: "Invalid tool call from the model — asking it to retry" });
                    rt.db.addMessage(sid, { role: "user", content: `[Your last tool call could not be executed: ${hint}. Retry it. Inside JSON strings escape every double quote as \\" and newlines as \\n. For large content prefer several smaller patch calls, or write_file with the complete file.]`, meta: { tool_call_repair: true } });
                    result.iterations--;
                    budget.remaining++;
                    continue;
                }
                if (e instanceof ProviderError && e.kind === "compute" && computeRetries++ < 3) {
                    // Metal/llama.cpp "Compute error": the prompt is too heavy for the GPU right now. Shrink it and try again.
                    emit({ type: "status", text: `The model server hit a GPU compute error — compressing the conversation and retrying (${computeRetries}/3)` });
                    try {
                        await compressSession(rt, sid, { signal: o.signal, reason: "GPU compute error" });
                        compressedThisTurn++;
                    }
                    catch (ce) {
                        log.warn(`compress after compute error failed: ${errMsg(ce)}`);
                    }
                    await new Promise((r) => setTimeout(r, 3000 * computeRetries));
                    result.iterations--;
                    budget.remaining++;
                    continue;
                }
                if (e instanceof ProviderError && e.kind === "context_length" && overflowRetries++ < 3) {
                    emit({ type: "status", text: "Context too long — compressing and retrying…" });
                    await compressSession(rt, sid, { signal: o.signal, reason: "provider rejected context length" });
                    compressedThisTurn++;
                    result.iterations--;
                    budget.remaining++;
                    continue;
                }
                throw e;
            }
            usage.input += resp.usage.input;
            usage.output += resp.usage.output;
            if (resp.usage.input > 0 && lastRawEstimate > 0)
                tokenCalib = Math.min(3, Math.max(1, resp.usage.input / lastRawEstimate));
            rt.db.addUsage({ session_id: sid, model: resp.model, input_tokens: resp.usage.input, output_tokens: resp.usage.output, cached_tokens: resp.timings?.cacheTokens, kind: o.depth ? "subagent" : "main" });
            emit({ type: "model_call", model: resp.model, usage: resp.usage, timings: resp.timings, context: { used: resp.usage.input + resp.usage.output, window: provider.contextWindow, compact_at: rt.cfg.data.compression.enabled ? rt.cfg.data.compression.threshold : null } });
            if (!resp.toolCalls.length && !resp.content.trim()) {
                // an empty answer, often after long thinking (NVIDIA mistral-large-4 on DineFlow US0417 did this for hours): retrying
                // the same messages gives the same empty answer, so tell the model what happened and carry its own plan forward
                if (emptyRetries++ < 2) {
                    emit({ type: "status", text: "Empty model response — retrying with a nudge" });
                    const plan = (resp.reasoning ?? "").trim().slice(-1200);
                    rt.db.addMessage(sid, { role: "user", content: `[Your last reply was empty: no answer and no tool call.${plan ? ` Your own thinking ended with:\n"""${plan}"""\nDo that now.` : ""} Make the next tool call now (write_file, patch or terminal) for the very next step; keep thinking short.]`, meta: { empty_nudge: true } });
                    result.iterations--;
                    budget.remaining++;
                    continue;
                }
                result.final = "(The model returned an empty response. Try rephrasing, or switch models with /model.)";
                rt.db.addMessage(sid, { role: "assistant", content: result.final });
                break;
            }
            if (resp.toolCalls.length) {
                // loop detection: small models sometimes finish, then keep re-sending the same summary with a rotating set
                // of tool calls (run tests → read plan → save skill → …). Warn once, then end the turn.
                const text = (resp.content ?? "").replace(/\s+/g, " ").trim();
                const sameText = text.length >= 80 && recentTexts.includes(text);
                textRepeats = sameText ? textRepeats + 1 : 0;
                if (text) {
                    recentTexts.push(text);
                    if (recentTexts.length > 4)
                        recentTexts.shift();
                }
                const keys = resp.toolCalls.map(callKey);
                for (const k of keys) {
                    recent.push(k);
                    if (recent.length > LOOP_WINDOW)
                        recent.shift();
                }
                const maxCount = Math.max(...keys.map((k) => recent.filter((x) => x === k).length));
                // the same read/listing again and again: with the write-nudge on, first switch reading off (this call is refused and
                // the model must write) instead of ending the attempt — seen on four cards stuck re-listing folders, not doing harm
                if (maxCount >= 5 && textRepeats < 2 && !repeatEscalated && WRITE_ONLY_AFTER !== Infinity) {
                    repeatEscalated = true;
                    noWriteSteps = Math.max(noWriteSteps, WRITE_ONLY_AFTER);
                    writeOnlyNoted = false;
                    recent.length = 0;
                    emit({ type: "status", text: "Repeating the same call — reading switched off until the model writes" });
                }
                else if (textRepeats >= 2 || maxCount >= 5) {
                    const why = textRepeats >= 2 ? "repeating the same reply" : `making the same ${resp.toolCalls[keys.findIndex((k) => recent.filter((x) => x === k).length === maxCount)].name} call over and over`;
                    emit({ type: "status", text: `Stopped a repeating loop: the model kept ${why}` });
                    result.final = resp.content?.trim() || `(Stopped: the model kept ${why}.)`;
                    if (alreadyShown(result.final)) {
                        emit({ type: "discard_text" });
                        result.repeatedFinal = true;
                    }
                    rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { loop_stopped: true } });
                    break;
                }
                const staleNote = !staleWarned && text && replaysOld(resp.content ?? "")
                    ? `\n\n[Note: this reply repeats your answer to an earlier request. The current request is:\n"${(o.userText ?? "").slice(0, 800)}"\nWork on that request now (if it names a file, read it and do what it asks) — do not redo finished work.]`
                    : "";
                if (staleNote)
                    staleWarned = true;
                const loopNote = staleNote || sameText || maxCount >= 3
                    ? staleNote || `\n\n[Note: you are repeating yourself — ${sameText ? "you already sent this exact reply" : "you have made this call several times"} and the results have not changed. If the task is complete, reply with your final answer and NO tool calls. Otherwise do something different.]`
                    : "";
                const dupStep = !!text && alreadyShown(resp.content ?? "");
                if (dupStep)
                    emit({ type: "discard_text" }); // hide the repeat; keep only the tool calls
                else if (text)
                    shownTexts.push(resp.content);
                rt.db.addMessage(sid, { role: "assistant", content: dupStep ? null : resp.content || null, tool_calls: resp.toolCalls });
                emit({ type: "assistant_step", text: resp.content, calls: resp.toolCalls.map((c) => ({ id: c.id, name: c.name })) });
                const safe = rt.cfg.data.agent.parallel_tools && resp.toolCalls.length > 1 &&
                    resp.toolCalls.every((c) => rt.tools.resolveName(c.name, tools)?.parallelSafe);
                const outputs = new Array(resp.toolCalls.length);
                // the reply hit the output-token limit: its last call was cut off mid-arguments. Never run it — JSON repair
                // would "close" the string and e.g. write half a file — and tell the model how to split the work.
                const cutOff = resp.finishReason === "length" ? resp.toolCalls.length - 1 : -1;
                const run = async (c, i) => {
                    if (i !== cutOff)
                        return execOne(c);
                    // a short cut-off call means the thinking ate the limit, not that the arguments were big: splitting cannot help
                    const thought = c.arguments.length < 2000 && (resp.reasoning ?? "").length > 4 * c.arguments.length + 2000;
                    const msg = `error: your reply reached the output token limit while writing this ${c.name} call (${c.arguments.length} characters), so it was cut off and NOT executed. ` +
                        (thought ? `Your thinking (${(resp.reasoning ?? "").length} characters) used up the limit before the call was written. Think briefly, then make the call at once; plan in small steps and write files in parts of about 150 lines.`
                            : c.name === "write_file" ? "Split the file: write_file the first part (about 150 lines), then add the rest with further write_file calls using append=true." : "Send smaller arguments, splitting the work over several calls.");
                    emit({ type: "tool_end", id: c.id, name: c.name, ok: false, result: msg, ms: 0 });
                    return msg;
                };
                if (safe) {
                    await Promise.all(resp.toolCalls.map(async (c, i) => { outputs[i] = await run(c, i); }));
                }
                else {
                    for (const [i, c] of resp.toolCalls.entries()) {
                        if (o.signal.aborted) {
                            outputs[i] = "[skipped: interrupted by user]";
                            continue;
                        }
                        outputs[i] = await run(c, i);
                    }
                }
                // write-nudge (agent.write_nudge_after): a long run of steps that write nothing gets one note per run
                if (nudgeAfter > 0) {
                    // a write counts as progress only when it is real work: when the card lists its files, a write to one of them, to
                    // the folders its check runs, or to a test file. (Seen: a model writing an 11-byte scratch file just to reset this
                    // counter, deleting it, and going back to reading.) Terminal writes (git commit, mkdir, redirects) still count.
                    const sm2 = rt.db.getSession(sid)?.meta ?? {};
                    const cardFiles = Array.isArray(sm2.card_files) ? sm2.card_files : [];
                    const checkPaths = Array.isArray(sm2.check_paths) ? sm2.check_paths : [];
                    const cwdW = rt.sessionCwd(sid);
                    const realWrite = (c) => {
                        if (!cardFiles.length)
                            return true;
                        let p = "";
                        try {
                            p = String(JSON.parse(c.arguments || "{}").path ?? "");
                        }
                        catch {
                            return false;
                        }
                        const rel = relative(cwdW, resolve(cwdW, p));
                        if (/\.(tmp|bak|swp|orig)$|tmp_|_tmp|scratch/i.test(rel))
                            return false;
                        // the card notebook counts once it holds real notes (a discovery step is work, a 10-byte file is not)
                        const notesFile = typeof sm2.card_notes === "string" ? sm2.card_notes : "";
                        if (notesFile && rel === relative(cwdW, resolve(cwdW, notesFile))) {
                            try {
                                return statSync(resolve(cwdW, notesFile)).size >= 300;
                            }
                            catch {
                                return false;
                            }
                        }
                        return cardFiles.some((f) => relative(cwdW, resolve(cwdW, f)) === rel) || checkPaths.some((d) => rel === d || rel.startsWith(d.replace(/\/$/, "") + "/")) || /(^|\/)(tests?\/|test_)|\.test\./.test(rel);
                    };
                    const wrote = resp.toolCalls.some((c, i) => ((c.name === "write_file" || c.name === "patch") && !/^error/.test(outputs[i] ?? "") && realWrite(c)) || c.name === "kanban" ||
                        (c.name === "terminal" && (() => { try {
                            return WRITES.test(String(JSON.parse(c.arguments || "{}").command ?? ""));
                        }
                        catch {
                            return false;
                        } })())) ||
                        cardFilesChanged(cardFiles, cwdW); // a command that made or changed a card file (a recorder writing its mp4) is progress
                    noWriteSteps = wrote ? 0 : noWriteSteps + 1;
                    if (wrote) {
                        writeOnlyNoted = false;
                        refusedInRow = 0;
                        lastRealWriteAt = Date.now();
                        writeOnlyByClock = 0;
                    }
                    else if (cardFiles.length && writeOnlyMinutes > 0 && Date.now() - lastRealWriteAt >= writeOnlyMinutes * 60_000 && noWriteSteps < WRITE_ONLY_AFTER) {
                        noWriteSteps = WRITE_ONLY_AFTER;
                        writeOnlyByClock = Math.max(1, Math.round((Date.now() - lastRealWriteAt) / 60_000)); // the write-only note below says why
                    }
                    if (noWriteSteps >= WRITE_ONLY_AFTER) {
                        if (!writeOnlyNoted) {
                            outputs[outputs.length - 1] += `\n\n${WRITE_ONLY_NOTE(noWriteSteps)}`;
                            writeOnlyNoted = true;
                        }
                    }
                    else if (noWriteSteps > 0 && noWriteSteps % nudgeAfter === 0)
                        outputs[outputs.length - 1] += `\n\n[Harness note: ${noWriteSteps} steps in a row without writing anything. You have read enough to start. Write the file(s) this task needs now with write_file (a complete first version is better than more reading), then run the check and fix what it reports.]`;
                }
                // repeated-search guard: the same file searched or read again and again (grep variants evade the exact-repeat checks)
                if (SEARCH_STOP_AT !== Infinity) {
                    const cwdNow = rt.sessionCwd(sid);
                    let stop = false;
                    const seenThisStep = new Set(); // several calls on one file in the same step count once
                    for (const [i, c] of resp.toolCalls.entries()) {
                        const sf = searchedFiles(c, cwdNow);
                        if (sf.written) {
                            for (const p of sf.written)
                                for (const k of [...searchHits.keys()])
                                    if (k === p || k.startsWith(`${p}#`))
                                        searchHits.delete(k);
                            continue;
                        }
                        const over = [];
                        for (const key of sf.searched) {
                            // a page of read_file counts under its own key (only re-reading that page repeats); greps count per file
                            if (seenThisStep.has(key))
                                continue;
                            seenThisStep.add(key);
                            const p = key.replace(/#page\d+$/, "");
                            const n = (searchHits.get(key) ?? 0) + 1;
                            searchHits.set(key, n);
                            if (n >= SEARCH_NOTE_AT)
                                over.push(`${relative(cwdNow, p) || p} (${n} times)`);
                            if (n >= SEARCH_STOP_AT)
                                stop = true;
                        }
                        if (over.length && !stop)
                            outputs[i] += `\n\n[Harness note: you have now searched or read ${over.join(", ")} in this task. Searching it again will not show anything new: the facts you need are in what you already read. Write the file(s) now, or comment on the ticket what is missing.]`;
                    }
                    if (stop) {
                        if (noWriteSteps < WRITE_ONLY_AFTER)
                            noWriteSteps = WRITE_ONLY_AFTER;
                        writeOnlyNoted = true;
                        outputs[outputs.length - 1] += `\n\n[Harness note: you searched the same file ${SEARCH_STOP_AT} or more times. Reading is switched off now: only write_file, patch and kanban work until you write a file. ` +
                            `Write the file(s) this task needs from what you already know; if a fact is truly missing, put a TODO_OWNER placeholder and comment on the ticket, then go on.]`;
                    }
                }
                // read-without-act guard (read_file, and plain "cat FILE"-style terminal reads)
                for (const [i, c] of resp.toolCalls.entries()) {
                    if (c.name === "terminal") {
                        try {
                            const m = READ_CMD.exec(String(JSON.parse(c.arguments || "{}").command ?? ""));
                            if (m && !/^error|exit code: [1-9]/.test(outputs[i] ?? "")) {
                                const k = `${isAbsolute(m[4]) ? m[4] : resolve(baseDir, m[4])}#1`;
                                const n = (fileReads.get(k) ?? 0) + 1;
                                fileReads.set(k, n);
                                if (n >= 2)
                                    outputs[i] += `\n\n[Note: you already read ${m[4]} earlier in this task and have not changed it since. Do not read it again — make the change now with patch or write_file.]`;
                            }
                        }
                        catch { /* not JSON */ }
                        continue;
                    }
                    const p = pathOf(c);
                    if (!p)
                        continue;
                    if (c.name === "write_file" || c.name === "patch") {
                        for (const k of [...fileReads.keys()])
                            if (k.startsWith(`${p}#`))
                                fileReads.delete(k);
                        continue;
                    }
                    if (c.name !== "read_file" || /^error/.test(outputs[i] ?? ""))
                        continue;
                    const offsetKey = `${p}#${(() => { try {
                        return JSON.parse(c.arguments || "{}").offset ?? 1;
                    }
                    catch {
                        return 1;
                    } })()}`;
                    const n = (fileReads.get(offsetKey) ?? 0) + 1;
                    fileReads.set(offsetKey, n);
                    if (n >= 2)
                        outputs[i] += `\n\n[Note: you already read this part of ${(() => { try {
                            return String(JSON.parse(c.arguments || "{}").path);
                        }
                        catch {
                            return p;
                        } })()} earlier in this task and have not changed the file since. Do not read it again — make the change now with patch or write_file.]`;
                }
                // a command that already succeeded and gave the same output again: tell the model it is DONE (weak models re-run it forever)
                for (const [i, c] of resp.toolCalls.entries()) {
                    const k = keys[i], out = (outputs[i] ?? "").replace(/\n?\[cwd is now [^\]]*\]\s*$/, "");
                    const prev = lastOut.get(k);
                    if (prev !== undefined && prev === out && !/^(error|\[skipped)/i.test(out) && !/exit(ed)?( code)?:? ?[1-9]/i.test(out))
                        outputs[i] += `\n\n[Note: this exact ${c.name} call already SUCCEEDED earlier with the same output. It is finished — the state is already as you wanted. Do NOT run it again. Go to the next item on your todo_list.]`;
                    lastOut.set(k, out);
                }
                if (loopNote)
                    outputs[outputs.length - 1] += loopNote;
                {
                    const inbox = sessionInboxes.get(sid);
                    const fresh = inbox && outputs.length ? inbox() : [];
                    if (fresh.length)
                        outputs[outputs.length - 1] += `\n\n[NEW COMMENT on your card from the person watching this work (added just now; it overrides what you planned). Read it and follow it:\n${fresh.join("\n---\n")}]`;
                }
                const probe = stallMs > 0 ? progressProbes.get(sid) : undefined;
                if (probe) {
                    const wroteNow = resp.toolCalls.some((c) => c.name === "write_file" || c.name === "patch" || (c.name === "terminal" && /git (commit|add)|npm (install|i)\b/.test(c.arguments)));
                    if (wroteNow || Date.now() - lastProbeAt > 5 * 60_000) {
                        lastProbeAt = Date.now();
                        try {
                            const sig = await probe();
                            if (sig !== lastSig) {
                                lastSig = sig;
                                lastChangeAt = Date.now();
                                stallState.set(sid, { sig, at: lastChangeAt });
                            }
                        }
                        catch { /* a probe failure is not progress either */ }
                    }
                    // the card's check passes and its work is committed: finish now instead of letting the model keep going
                    if (lastSig === "DONE") {
                        resp.toolCalls.forEach((c, i) => rt.db.addMessage(sid, { role: "tool", tool_call_id: c.id, name: c.name, content: outputs[i] }));
                        emit({ type: "status", text: "The card's check passes and the work is committed — finishing" });
                        result.final = "Done: the card's check passes and the work is committed (the harness checked it after the last change).";
                        rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { check_passed: true } });
                        result.toolCalls += resp.toolCalls.length;
                        break;
                    }
                    if (Date.now() - lastChangeAt > stallMs) {
                        resp.toolCalls.forEach((c, i) => rt.db.addMessage(sid, { role: "tool", tool_call_id: c.id, name: c.name, content: outputs[i] }));
                        const mins = Math.round((Date.now() - lastChangeAt) / 60_000);
                        emit({ type: "status", text: `Stopped: no progress for ${mins} min` });
                        result.final = `(Stopped: no progress — the card's check has given the same result for ${mins} minutes${lastSig ? `: ${lastSig.slice(0, 200)}` : ""}.)`;
                        rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { loop_stopped: true, stalled: true } });
                        result.toolCalls += resp.toolCalls.length;
                        break;
                    }
                }
                // reading switched off and the model still only asks to read: end the attempt now instead of burning more steps
                if (refusedInRow >= 8) {
                    resp.toolCalls.forEach((c, i) => rt.db.addMessage(sid, { role: "tool", tool_call_id: c.id, name: c.name, content: outputs[i] }));
                    const why = `asking to read after reading was switched off (${refusedInRow} refusals in a row) instead of writing`;
                    emit({ type: "status", text: `Stopped: the model kept ${why}` });
                    result.final = `(Stopped: the model kept ${why}.)`;
                    rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { loop_stopped: true } });
                    result.toolCalls += resp.toolCalls.length;
                    break;
                }
                const steer = o.takeSteer?.();
                if (steer)
                    outputs[outputs.length - 1] += `\n\n[Message from the user while you were working]: ${steer}`;
                resp.toolCalls.forEach((c, i) => rt.db.addMessage(sid, { role: "tool", tool_call_id: c.id, name: c.name, content: outputs[i] }));
                result.toolCalls += resp.toolCalls.length;
                if (o.signal.aborted)
                    throw Object.assign(new Error("interrupted"), { name: "AbortError" });
                continue;
            }
            result.final = resp.content.trim();
            if (alreadyShown(result.final)) {
                emit({ type: "discard_text" });
                result.repeatedFinal = true;
            }
            else if (!repeatNudged && replaysOld(result.final)) {
                // ask once for a real answer; the copy is not kept in history (it would reinforce the pattern)
                repeatNudged = true;
                emit({ type: "discard_text" });
                emit({ type: "status", text: "The reply repeated the previous answer — asking the model to respond to your latest message" });
                rt.db.addMessage(sid, { role: "assistant", content: "[I repeated my previous answer instead of responding — discarded.]", meta: { repeat_discarded: true } });
                rt.db.addMessage(sid, { role: "user", content: `[Harness note: your reply repeated your previous answer and did not respond to the latest message:\n"${(o.userText ?? "").slice(0, 800)}"\nRespond to that message now. If it names a file, read the file and do what it asks.]`, meta: { repeat_nudge: true, source: "harness" } });
                result.final = "";
                continue;
            }
            rt.db.addMessage(sid, { role: "assistant", content: result.final });
            break;
        }
        if (result.budgetExhausted && !result.final) {
            emit({ type: "status", text: "Iteration budget reached — asking for a summary" });
            const history = rt.db.getMessages(sid);
            const last = history[history.length - 1];
            const note = "[Iteration budget reached. Stop calling tools. Summarize what you accomplished, what remains, and the next step.]";
            const msgs = [{ role: "system", content: rt.db.getSession(sid)?.system_prompt ?? "" }, ...history];
            if (last?.role === "tool")
                msgs[msgs.length - 1] = { ...last, content: `${last.content}\n\n${note}` };
            else
                msgs.push({ role: "user", content: note });
            const r = await provider.chat({ messages: msgs, signal: o.signal, effort: effortOf(rt, sid), onToken: (t) => emit({ type: "token", text: t }), stream: rt.cfg.data.agent.stream });
            result.final = r.content.trim() || "(stopped: iteration budget reached)";
            rt.db.addMessage(sid, { role: "assistant", content: result.final, meta: { budget_summary: true } });
        }
    }
    catch (e) {
        if (isAbort(e) || o.signal.aborted) {
            result.interrupted = true;
            repairDangling(rt, sid, "(interrupted)");
            result.final = result.final || "(interrupted)";
        }
        else {
            result.error = errMsg(e);
            log.error(`turn failed in ${sid}: ${result.error}`);
            const msg = `Error: ${result.error}`;
            repairDangling(rt, sid, msg);
            result.final = msg;
        }
    }
    return result;
}
/** Make the stored history valid again after an interruption or crash. */
export function repairDangling(rt, sid, closing) {
    const msgs = rt.db.getMessages(sid);
    const last = msgs[msgs.length - 1];
    if (!last)
        return;
    if (last.role === "assistant" && !last.tool_calls?.length)
        return;
    // tool calls without results (all or some siblings)
    const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant" && m.tool_calls?.length);
    if (lastAssistant) {
        const after = msgs.slice(msgs.indexOf(lastAssistant) + 1);
        const have = new Set(after.filter((m) => m.role === "tool").map((m) => m.tool_call_id));
        for (const c of lastAssistant.tool_calls)
            if (!have.has(c.id))
                rt.db.addMessage(sid, { role: "tool", tool_call_id: c.id, name: c.name, content: "[interrupted before this tool ran]" });
    }
    const now = rt.db.getMessages(sid);
    if (now[now.length - 1]?.role === "user" || now[now.length - 1]?.role === "tool") {
        rt.db.addMessage(sid, { role: "assistant", content: closing, meta: { interrupted: true } });
    }
}
/** Undo a script's wipe of project files (most lines gone, or deleted) and tell the model what happened. */
function restoreShrunk(rt, cwd, checkpoint) {
    const hit = rt.checkpoints.shrunkSince(cwd, checkpoint);
    if (!hit.length)
        return "";
    rt.checkpoints.restorePaths(cwd, checkpoint, hit.map((h) => h.path));
    log.warn(`restored ${hit.length} file(s) wiped by a script: ${hit.map((h) => h.path).join(", ")}`);
    return `\n\n[harness] This command removed most of ${hit.map((h) => `${h.path} (${h.was}→${h.now} lines)`).join(", ")}; ` +
        `${hit.length === 1 ? "it was" : "they were"} put back. Change existing files with patch instead of rewriting them from a script.`;
}
