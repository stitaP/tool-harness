/**
 * harnessd HTTP server: web chat UI, JSON API + Server-Sent Events, an
 * OpenAI-compatible endpoint, and inbound webhooks. Zero dependencies.
 * Binds to 127.0.0.1 by default; every API call needs the local token.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir, totalmem } from "node:os";
import { benchText, summarize } from "../runtime/bench.js";
import { MCP_PRESETS, presetConfig } from "../mcp/presets.js";
import { currentBrowserId, detectBrowsers, resetBrowsers, testBrowser } from "../tools/browser.js";
import { resourcePath } from "../util/resources.js";
import { uiPage } from "./ui.js";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { VERSION } from "../runtime/runtime.js";
import { listCommands, looksLikeCommand, runCommand, runInputPrefix, insights } from "../runtime/commands.js";
import { barePathHint, expandReferences } from "../prompt/references.js";
import { goalKey, loopKey, heartbeatKey } from "../loop/autonomy.js";
import { handleChatCompletions, handleModels } from "./openai-api.js";
import { activity, boardSummary, cardDetail, evidenceFile } from "../kanban/dashboard.js";
import { enrichBoard, describeEnrich } from "../kanban/enrich.js";
import { startDesignJob, designJob, stopDesignJob } from "../kanban/design.js";
import { talkAboutStory, applyFeedback, reviewData, setApproval } from "../kanban/review.js";
import { allSwarmAgentDefs, runSwarm, swarmProjectDir, testSwarmAgents } from "../kanban/swarm.js";
import { executeProviderConsole, listProviderKeys, parseProviderSnippet, keyNameFor, saveProviderKeys } from "./provider-console.js";
import { connectProvider, forgetProvider, keyNameForUrl, listProviderModels, listProviders } from "./provider-catalog.js";
import { discoverLocalModels, LocalLlmManager, tokenizeWithQwen } from "./local-llm.js";
import { log } from "../util/log.js";
import { convertToMarkdown } from "../rag/convert.js";
import { MIME, chatDocuments, docEntry, docKind, fetchDocUrl, isUrl, listFolder, resolveDoc, viewBlocked } from "../runtime/documents.js";
import { errMsg } from "../util/misc.js";
export function serverToken(home) {
    const p = join(home, "server.token");
    if (existsSync(p))
        return readFileSync(p, "utf8").trim();
    const t = randomBytes(24).toString("base64url");
    writeFileSync(p, t);
    try {
        chmodSync(p, 0o600);
    }
    catch { /* windows */ }
    return t;
}
function uiDir() { return resourcePath("ui"); }
async function body(req, limit = 25 * 1024 * 1024) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
        size += c.length;
        if (size > limit)
            throw new Error("request too large");
        chunks.push(c);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!raw)
        return {};
    try {
        return JSON.parse(raw);
    }
    catch {
        return { _raw: raw };
    }
}
function json(res, status, data) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(data));
}
const run = promisify(execFile);
const isDir = (p) => { try {
    return statSync(p).isDirectory();
}
catch {
    return false;
} };
const SETTINGS = {
    "model.name": { type: "string" }, "model.base_url": { type: "string" }, "model.provider": { type: "enum", values: ["openai", "anthropic"] },
    "model.context_window": { type: "int", min: 1024, max: 2_000_000 }, "model.max_output_tokens": { type: "int", min: 0, max: 200_000 },
    "model.temperature": { type: "number", min: 0, max: 2 }, "model.request_timeout": { type: "int", min: 10, max: 86_400 },
    "agent.tool_profile": { type: "enum", values: ["slm", "standard", "full"] }, "agent.max_iterations": { type: "int", min: 1, max: 1000 },
    "agent.personality": { type: "string" }, "agent.default_cwd": { type: "string" }, "approvals.mode": { type: "enum", values: ["ask", "deny", "yolo"] },
    "compression.enabled": { type: "bool" }, "compression.threshold": { type: "number", min: 0.3, max: 0.95 },
    "goals.max_turns": { type: "int", min: 1, max: 2000 },
    "delegation.max_concurrent": { type: "int", min: 1, max: 16 }, "delegation.max_iterations": { type: "int", min: 1, max: 500 },
    "web.docs_lookup": { type: "enum", values: ["ask", "always", "never"] }, "web.search_provider": { type: "enum", values: ["duckduckgo", "searxng", "brave", "tavily"] },
    "cron.enabled": { type: "bool" }, "cron.approval_mode": { type: "enum", values: ["deny", "ask", "yolo"] },
    // per-tool settings (Settings → Tools)
    "terminal.backend": { type: "enum", values: ["local", "docker", "ssh"] }, "terminal.shell": { type: "string" }, "terminal.timeout": { type: "int", min: 5, max: 86_400 },
    "terminal.docker_image": { type: "string" }, "terminal.ssh_host": { type: "string" },
    "browser.mode": { type: "enum", values: ["launch", "connect"] }, "browser.headless": { type: "bool" }, "browser.channel": { type: "string" },
    "browser.cdp_url": { type: "string" }, "browser.executable_path": { type: "string" },
    "desktop.enabled": { type: "bool" }, "desktop.approve_reads": { type: "bool" }, "capture.enabled": { type: "bool" }, "capture.skip_permission_check": { type: "bool" },
    "web.searxng_url": { type: "string" }, "web.allow_private": { type: "bool" }, "web.docs_domains": { type: "list" }, "web.egress_allowlist": { type: "list" },
    "checkpoints.enabled": { type: "bool" }, "agent.max_tool_output_chars": { type: "int", min: 1000, max: 1_000_000 }, "agent.parallel_tools": { type: "bool" },
    "security.redact_tool_output": { type: "bool" }, "security.blocked_paths": { type: "list" }, "security.protected_paths": { type: "list" },
    "memory.memory_chars": { type: "int", min: 200, max: 100_000 }, "memory.user_chars": { type: "int", min: 200, max: 100_000 },
    "curator.enabled": { type: "bool" }, "curator.auto_save_skills": { type: "bool" },
};
function coerceSetting(spec, v) {
    switch (spec.type) {
        case "string": return typeof v === "string" ? v.trim() : undefined;
        case "bool": return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : undefined;
        case "enum": return spec.values.includes(v) ? v : undefined;
        case "int": {
            const n = Number(v);
            return Number.isInteger(n) && n >= spec.min && n <= spec.max ? n : undefined;
        }
        case "number": {
            const n = Number(v);
            return Number.isFinite(n) && n >= spec.min && n <= spec.max ? n : undefined;
        }
        case "list": {
            const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n,]/) : null;
            return arr ? arr.map((x) => String(x).trim()).filter(Boolean) : undefined;
        }
    }
}
/** Apple-silicon GPU memory from the IOAccelerator registry (no sudo). null elsewhere. */
async function gpuStats() {
    if (process.platform !== "darwin")
        return null;
    try {
        const { stdout } = await run("ioreg", ["-r", "-d", "1", "-c", "IOAccelerator"], { timeout: 3000 });
        const num = (k) => { const m = new RegExp(`"${k}"=(\\d+)`).exec(stdout); return m ? Number(m[1]) : undefined; };
        let limitMb = 0;
        try {
            limitMb = Number((await run("sysctl", ["-n", "iogpu.wired_limit_mb"], { timeout: 2000 })).stdout.trim()) || 0;
        }
        catch { /* older macOS */ }
        // iogpu.wired_limit_mb=0 means macOS's default GPU working-set cap, about 2/3 of RAM on 16-32 GB machines
        const limit = limitMb > 0 ? limitMb * 1048576 : Math.round(totalmem() * 2 / 3);
        return { inUse: num("In use system memory"), allocated: num("Alloc system memory"), utilization: num("Device Utilization %"), limit, limitIsDefault: limitMb <= 0, ram: totalmem() };
    }
    catch {
        return null;
    }
}
/** Live decode rate from llama.cpp's /slots: n_decoded growth of busy slots between two polls. */
let lastSlots = null;
async function liveRate(baseUrl) {
    if (!baseUrl)
        return null;
    try {
        const r = await fetch(baseUrl.replace(/\/v1\/?$/, "").replace(/\/+$/, "") + "/slots", { signal: AbortSignal.timeout(2000) });
        if (!r.ok)
            return null;
        const slots = await r.json();
        const now = Date.now(), tasks = new Map();
        let busy = 0, decoded = 0, delta = 0;
        for (const s of slots) {
            if (!s.is_processing || s.id_task === undefined)
                continue;
            const n = s.next_token?.[0]?.n_decoded ?? 0;
            busy++;
            decoded += n;
            tasks.set(s.id_task, n);
            const prev = lastSlots?.tasks.get(s.id_task);
            if (prev !== undefined && n >= prev)
                delta += n - prev;
        }
        const tps = lastSlots && now > lastSlots.at && busy ? delta / ((now - lastSlots.at) / 1000) : null;
        lastSlots = { at: now, tasks };
        return { slots: slots.length, busy, decoded, tps };
    }
    catch {
        return null;
    }
}
/** What the local model is doing right now, from its own log: reading the prompt (with %), writing (with tok/s) or idle. */
export function modelProgress(home) {
    let best = null;
    for (const f of ["model.log", "model-fast.log"]) {
        try {
            const path = join(home, f), st = statSync(path);
            if (!best || st.mtimeMs > best.t) {
                const fd = readFileSync(path, "utf8"), tail = fd.slice(-16000).split("\n");
                best = { t: st.mtimeMs, lines: tail, name: f === "model.log" ? "strong" : "fast" };
            }
        }
        catch { /* no log */ }
    }
    if (!best)
        return { phase: "unknown" };
    let prog = null, gen = null, idle = false;
    for (const l of [...best.lines].reverse()) {
        if (/update_slots: all slots are idle|slot\s+release:/.test(l)) {
            idle = true;
            break;
        }
        if (!prog && /prompt processing/.test(l)) {
            const m = /n_tokens\s*=\s*(\d+), progress\s*=\s*([0-9.]+)/.exec(l);
            if (m)
                prog = { tokens: +m[1], pct: +m[2] };
        }
        if (!gen && /tg\s*=/.test(l)) {
            const m = /n_gen\s*=\s*(\d+), tg\s*=\s*([0-9.]+)/.exec(l);
            if (m)
                gen = { n: +m[1], tps: +m[2] };
        }
        if (/launch_slot_/.test(l))
            break;
    }
    if (idle && !prog && !gen)
        return { phase: "idle", model: best.name };
    if (gen && (!prog || gen.n > 0))
        return { phase: "writing", tokens: gen.n, tps: gen.tps, model: best.name };
    if (prog)
        return { phase: "reading", percent: Math.round(prog.pct * 100), tokens: prog.tokens, model: best.name };
    return { phase: "reading", model: best.name }; // task launched, first progress line not written yet
}
function safeEq(a, b) {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}
export async function startServer(rt, opts = {}) {
    const host = opts.host ?? rt.cfg.data.server.host;
    const port = opts.port ?? rt.cfg.data.server.port;
    const token = serverToken(rt.home);
    const apiKey = rt.cfg.data.server.api_key || rt.cfg.secret("STITAP_API_KEY") || "";
    const webhooks = new Map();
    const lastProbes = new Map();
    const swarmJob = { active: false };
    const localLlm = new LocalLlmManager(rt);
    const allowedOrigins = new Set(rt.cfg.data.server.cors_origins ?? []);
    const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
    // recent model-call speeds for the side panel (in memory; token totals come from the usage table)
    const speeds = [];
    const contexts = new Map();
    speeds.push(...(rt.db.getMeta("stats_speeds") ?? [])); // last speeds from before a restart
    const contextOf = (id) => contexts.get(id) ?? rt.db.getMeta(`stats_ctx:${id}`) ?? null;
    rt.on("event", (ev) => {
        if (ev.type === "model_call" && ev.context) {
            contexts.set(ev.sessionId, { ...ev.context, at: Date.now() });
            rt.db.setMeta(`stats_ctx:${ev.sessionId}`, contexts.get(ev.sessionId)); // shown again after a restart
        }
        if (ev.type === "compressed")
            contexts.delete(ev.sessionId); // stale until the next call reports the new size
        if (!ev.timings)
            return;
        speeds.push({ at: Date.now(), sessionId: ev.sessionId, ...ev.timings, ...(ev.usage?.input ? { inputTokens: ev.usage.input } : {}) });
        if (speeds.length > 50)
            speeds.shift();
        rt.db.setMeta("stats_speeds", speeds.slice(-20));
    });
    // document viewer: one random key per folder an HTML page was shown from; it can read that folder only
    const siteKeys = new Map();
    const siteKey = (dir) => {
        for (const [k, d] of siteKeys)
            if (d === dir)
                return k;
        const k = randomBytes(16).toString("hex");
        siteKeys.set(k, dir);
        if (siteKeys.size > 200)
            siteKeys.delete(siteKeys.keys().next().value);
        return k;
    };
    const authed = (req, url) => {
        const h = String(req.headers["x-stitap-token"] ?? "");
        const bearer = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        const q = url.searchParams.get("token") ?? "";
        for (const cand of [h, bearer, q])
            if (cand && (safeEq(cand, token) || (apiKey && safeEq(cand, apiKey))))
                return true;
        return false;
    };
    const extraHosts = (rt.cfg.data.server?.allowed_hosts ?? []).map((h) => String(h).toLowerCase().replace(/:\d+$/, "")).filter(Boolean);
    const server = createServer(async (req, res) => {
        const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
        const origin = String(req.headers.origin ?? "");
        // DNS-rebinding guard for loopback binds
        const hostHeader = String(req.headers.host ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
        // extra names are exact matches the owner listed (server.allowed_hosts), e.g. the Mac's `tailscale serve` name
        if (loopback && !["localhost", "127.0.0.1", "::1", ...extraHosts].includes(hostHeader.toLowerCase())) {
            res.writeHead(403).end("forbidden host");
            return;
        }
        if (origin && allowedOrigins.has(origin)) {
            res.setHeader("access-control-allow-origin", origin);
            res.setHeader("access-control-allow-headers", "content-type, x-stitap-token, authorization");
            res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
            res.setHeader("vary", "origin");
        }
        if (req.method === "OPTIONS") {
            res.writeHead(204).end();
            return;
        }
        const p = url.pathname;
        try {
            // ── static UI ──
            if (req.method === "GET" && (p === "/" || p === "/index.html" || p === "/chat")) {
                const file = join(uiDir(), "index.html");
                if (!existsSync(file)) {
                    res.writeHead(404).end("UI not found");
                    return;
                }
                const html = uiPage(file).replace("__STITAP_TOKEN__", token);
                res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'" });
                res.end(html);
                return;
            }
            // boards dashboard: every board of every profile, with swarm activity and the jobs working on them
            if (req.method === "GET" && (p === "/boards" || p === "/boards/")) {
                const file = join(uiDir(), "boards.html");
                if (!existsSync(file)) {
                    res.writeHead(404).end("boards view not found");
                    return;
                }
                const api = `/api/boards/all?token=${encodeURIComponent(token)}`;
                const html = uiPage(file).replace("<script>", `<script>window.__BOARDS_API=${JSON.stringify(api)};window.__SWARM_PAGE="/swarm";`);
                res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" });
                res.end(html);
                return;
            }
            // swarm live view: one lane per agent, the file each one is writing now (the page gets the token to read its event stream)
            if (req.method === "GET" && (p === "/swarm" || p === "/swarm/")) {
                const file = join(uiDir(), "swarm.html");
                if (!existsSync(file)) {
                    res.writeHead(404).end("swarm view not found");
                    return;
                }
                const board = url.searchParams.get("board") ?? "";
                const ev = `/api/swarm/events?token=${encodeURIComponent(token)}${board ? `&board=${encodeURIComponent(board)}` : ""}`;
                const html = uiPage(file).replace("<script>", `<script>window.__SWARM_EVENTS=${JSON.stringify(ev)};window.__SWARM_TOKEN=${JSON.stringify(token)};window.__SWARM_BOARD=${JSON.stringify(board)};`);
                res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'" });
                res.end(html);
                return;
            }
            // guide workspaces: dashboard and settings for the pre-training side (split a guide by fact coverage, reorganize, create datasets)
            if (req.method === "GET" && ["/guides", "/guides/", "/guides/settings"].includes(p)) {
                const file = join(uiDir(), p === "/guides/settings" ? "guide-settings.html" : "guides.html");
                if (!existsSync(file)) {
                    res.writeHead(404).end("guides view not found");
                    return;
                }
                const html = uiPage(file).replace("<script>", `<script>window.__GUIDES_TOKEN=${JSON.stringify(token)};`);
                res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'" });
                res.end(html);
                return;
            }
            // workshop: cloud sessions, the agent's browser and the studio's pages, dashboards, videos and games
            if (req.method === "GET" && (p === "/workshop" || p === "/workshop/")) {
                const file = join(uiDir(), "workshop.html");
                if (!existsSync(file)) {
                    res.writeHead(404).end("workshop not found");
                    return;
                }
                res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self'" });
                return void res.end(uiPage(file).replace("<script>", `<script>window.__TOKEN=${JSON.stringify(token)};`));
            }
            // "Add to Home Screen" on a phone: the app's name and picture (nothing private, so no token)
            if (req.method === "GET" && p === "/manifest.webmanifest") {
                res.writeHead(200, { "content-type": "application/manifest+json", "cache-control": "max-age=3600" });
                return void res.end(JSON.stringify({ name: "BuildBanyan", short_name: "BuildBanyan", start_url: "./", scope: "./", display: "standalone", background_color: "#11181a", theme_color: "#11181a", icons: [{ src: "app-icon.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }] }));
            }
            if (req.method === "GET" && p === "/app-icon.png" && existsSync(join(uiDir(), "app-icon.png"))) {
                res.writeHead(200, { "content-type": "image/png", "cache-control": "max-age=86400" });
                return void res.end(readFileSync(join(uiDir(), "app-icon.png")));
            }
            if (p === "/favicon.ico") {
                res.writeHead(204).end();
                return;
            }
            if (p === "/api/health")
                return json(res, 200, { ok: true, version: VERSION });
            // token hand-off to the stitaP web app on an allow-listed origin
            if (p === "/api/pair" && req.method === "GET") {
                if (origin && !allowedOrigins.has(origin))
                    return json(res, 403, { error: "origin not allowed" });
                return json(res, 200, { token });
            }
            // ── webhooks (own secret, no token) ──
            if (p.startsWith("/webhook/") && req.method === "POST") {
                const name = decodeURIComponent(p.slice(9));
                const h = webhooks.get(name);
                if (!h)
                    return json(res, 404, { error: "unknown webhook" });
                return json(res, 200, await h(await body(req), req));
            }
            // ── HTML pages shown in the document viewer (own per-folder key, no token: the page can't learn the chat's token) ──
            const siteM = /^\/api\/site\/([0-9a-f]{32})\/(.*)$/.exec(p);
            if (siteM && req.method === "GET") {
                const root = siteKeys.get(siteM[1]);
                if (!root) {
                    res.writeHead(404).end("unknown or expired page key");
                    return;
                }
                const abs = resolve(root, decodeURIComponent(siteM[2]) || "index.html");
                if (abs !== root && !abs.startsWith(root.replace(/\/$/, "") + "/")) {
                    res.writeHead(403).end("outside the page's folder");
                    return;
                }
                if (basename(abs) === "data.js")
                    (await import("../studio/studio.js")).refresh(rt, root); // a dashboard's Refresh button
                if (!existsSync(abs) || statSync(abs).isDirectory() || viewBlocked(rt, abs)) {
                    res.writeHead(404).end("not found");
                    return;
                }
                res.writeHead(200, { "content-type": MIME[extname(abs).toLowerCase()] ?? (/\.(css)$/i.test(abs) ? "text/css; charset=utf-8" : /\.(m?js)$/i.test(abs) ? "text/javascript; charset=utf-8" : "application/octet-stream"),
                    "content-security-policy": "sandbox allow-scripts allow-popups allow-forms", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" });
                createReadStream(abs).pipe(res);
                return;
            }
            if (!authed(req, url))
                return json(res, 401, { error: "missing or invalid token" });
            if (p.startsWith("/api/workshop/")) {
                const [code, out] = await (await import("./workshop.js")).workshopApi(rt, p.slice(14), req.method ?? "GET", url.searchParams, () => body(req), siteKey);
                return json(res, code, out);
            }
            // ── OpenAI-compatible ──
            if (p === "/v1/models" && req.method === "GET")
                return handleModels(rt, res);
            if (p === "/v1/chat/completions" && req.method === "POST")
                return handleChatCompletions(rt, req, res, await body(req));
            // ── events (SSE) ──
            if (p === "/api/events" && req.method === "GET") {
                const sid = url.searchParams.get("session") ?? "";
                res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
                res.write(`event: hello\ndata: ${JSON.stringify({ session: sid })}\n\n`);
                if (sid)
                    rt.attached.set(sid, (rt.attached.get(sid) ?? 0) + 1);
                const send = (ev) => { if (!sid || ev.sessionId === sid || ev.sessionId === "*")
                    res.write(`data: ${JSON.stringify(ev)}\n\n`); };
                rt.on("event", send);
                const ka = setInterval(() => res.write(`: ping\n\n`), 15000);
                req.on("close", () => {
                    clearInterval(ka);
                    rt.off("event", send);
                    if (sid) {
                        const n = (rt.attached.get(sid) ?? 1) - 1;
                        if (n <= 0) {
                            rt.attached.delete(sid);
                            rt.lastSeen.set(sid, Date.now());
                        }
                        else
                            rt.attached.set(sid, n);
                    }
                });
                return;
            }
            if (p === "/api/info") {
                return json(res, 200, {
                    version: VERSION, home: rt.home, model: rt.cfg.data.model.name, provider: rt.cfg.data.model.provider, base_url: rt.cfg.data.model.base_url,
                    profile: rt.cfg.data.agent.tool_profile, approvals: rt.cfg.data.approvals.mode, terminal: rt.terminal.describe(), capabilities: rt.capabilities(),
                    commands: listCommands(), skills: rt.skills.list().map((s) => ({ name: s.name, description: s.description, category: s.category, source: s.source })),
                    store: rt.storeBridge.count, mcp: rt.mcp.summary(), policy: rt.cfg.policy ? { enforced: Object.keys(rt.cfg.policy.enforce ?? {}), message: rt.cfg.policy.message } : null,
                });
            }
            if (p === "/api/model/progress" && req.method === "GET")
                return json(res, 200, modelProgress(rt.home));
            if (p === "/api/stats" && req.method === "GET") {
                const sid = url.searchParams.get("session") ?? "";
                // input counts the whole prompt each call; cached = the part the server reused from its prompt cache (no compute)
                const sum = (rows) => ({
                    calls: rows.length, input: rows.reduce((n, r) => n + r.input_tokens, 0), output: rows.reduce((n, r) => n + r.output_tokens, 0),
                    cached: rows.reduce((n, r) => n + (r.cached_tokens ?? 0), 0), cachedKnown: rows.some((r) => typeof r.cached_tokens === "number"),
                });
                // a chat's own calls plus those of the chats it started (pipeline documents, subagents)
                const tree = sid ? rt.db.sessionTree(sid) : [];
                const treeSet = new Set(tree);
                const mine = sid ? speeds.filter((s) => treeSet.has(s.sessionId)) : speeds;
                const recentGen = mine.slice(-10).filter((s) => s.genTps > 0 && s.genTokens > 0);
                const avg = recentGen.length ? recentGen.reduce((n, s) => n + s.genTokens, 0) / recentGen.reduce((n, s) => n + s.genTokens / s.genTps, 0) : null;
                const recentCon = mine.slice(-10).filter((s) => (s.promptTps ?? 0) > 0 && ((s.promptTokens ?? s.inputTokens ?? 0) > 0));
                const consumeAvg = recentCon.length
                    ? recentCon.reduce((n, s) => n + (s.promptTokens ?? s.inputTokens ?? 0), 0) / recentCon.reduce((n, s) => n + (s.promptTokens ?? s.inputTokens ?? 0) / (s.promptTps ?? 1), 0)
                    : null;
                const [gpu, live] = await Promise.all([gpuStats(), rt.cfg.data.model.provider === "openai" ? liveRate(rt.cfg.data.model.base_url ?? "") : null]);
                const telemetry = rt.telemetry.snapshot();
                return json(res, 200, {
                    session: sid ? { ...sum(tree.flatMap((id) => rt.db.usageSince(0, id))), chats: tree.length } : null,
                    total: sum(rt.db.usageSince(0)),
                    rate: { last: mine.at(-1) ?? null, avg, consumeAvg, live },
                    generation: { tps: live?.tps ?? mine.at(-1)?.genTps ?? avg ?? telemetry.totals.gen_tps, avg_tps: avg, tpm: telemetry.totals.gen_tpm, total_tokens: telemetry.totals.output_tokens },
                    consumption: { tps: mine.at(-1)?.promptTps ?? consumeAvg ?? telemetry.totals.consume_tps, avg_tps: consumeAvg, tpm: telemetry.totals.consume_tpm, total_tokens: telemetry.totals.input_tokens, cached_tokens: telemetry.totals.cached_tokens },
                    telemetry,
                    gpu, context_window: rt.providerFor(sid).contextWindow || rt.cfg.data.model.context_window,
                    // a chat running a pipeline does its work in child chats: show the running document's context there
                    context: sid ? contextOf(sid) ?? (() => { const cur = rt.pipelines.get(sid)?.items.find((i) => i.status === "running"); return cur?.sessionId ? contextOf(cur.sessionId) : null; })() : null,
                    pipeline: sid ? (() => { const p = rt.pipelines.get(sid); if (!p)
                        return null; const cur = p.items.find((i) => i.status === "running"); return { status: p.status, done: p.items.filter((i) => i.status === "done").length, stuck: p.items.filter((i) => i.status === "stuck").length, total: p.items.length, current: cur ? `${cur.name} (attempt ${cur.attempts})` : null }; })() : null,
                    compact_at: rt.cfg.data.compression.enabled ? rt.cfg.data.compression.threshold : null,
                });
            }
            if (p === "/api/telemetry" && req.method === "GET")
                return json(res, 200, rt.telemetry.snapshot());
            if (p === "/api/telemetry/reset" && req.method === "POST") {
                rt.telemetry.reset();
                return json(res, 200, rt.telemetry.snapshot());
            }
            // ── provider console (NVIDIA Build, OpenRouter, custom OpenAI snippets) ──
            if (p === "/api/providers/catalog" && req.method === "GET")
                return json(res, 200, listProviders(rt));
            if ((p === "/api/providers/models" && req.method === "GET") || (p === "/api/providers/connect" && req.method === "POST")) {
                try {
                    return json(res, 200, req.method === "GET" ? await listProviderModels(rt, url.searchParams.get("id") ?? "") : await connectProvider(rt, await body(req)));
                }
                catch (e) {
                    return req.method === "GET" ? json(res, 400, { error: errMsg(e) }) : json(res, 200, { ok: false, saved: false, message: errMsg(e) });
                }
            }
            if (p === "/api/providers/forget" && req.method === "POST")
                return json(res, 200, forgetProvider(rt, String((await body(req)).id ?? "")));
            if (p === "/api/providers/keys" && req.method === "GET")
                return json(res, 200, { keys: listProviderKeys(rt) });
            if (p === "/api/providers/keys" && req.method === "POST") {
                const b = await body(req);
                const map = b.keys && typeof b.keys === "object"
                    ? b.keys
                    : (b.env_name && b.value ? { [String(b.env_name)]: String(b.value) } : {});
                return json(res, 200, saveProviderKeys(rt, map));
            }
            if (p === "/api/providers/parse" && req.method === "POST") {
                const b = await body(req);
                const r = parseProviderSnippet(String(b.snippet ?? ""));
                return json(res, 200, r.api_key ? r : { ...r, api_key_env_suggested: keyNameForUrl(r.base_url) ?? keyNameFor(rt, r.provider_kind, r.api_key_env_suggested) });
            }
            if (p === "/api/providers/execute" && req.method === "POST") {
                const b = await body(req);
                try {
                    return json(res, 200, await executeProviderConsole(rt, b));
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            // ── local LLM & Qwen tokenizer ──
            if (p === "/api/local/models" && req.method === "GET") {
                return json(res, 200, discoverLocalModels(url.searchParams.get("dir") ?? undefined));
            }
            if (p === "/api/local/status" && req.method === "GET") {
                return json(res, 200, await localLlm.status());
            }
            if (p === "/api/local/start" && req.method === "POST") {
                const b = await body(req);
                try {
                    return json(res, 200, await localLlm.start(b));
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/local/stop" && req.method === "POST") {
                return json(res, 200, await localLlm.stop());
            }
            if (p === "/api/local/tokenize" && req.method === "POST") {
                const b = await body(req);
                return json(res, 200, await tokenizeWithQwen({ text: String(b.text ?? ""), port: b.port ? Number(b.port) : undefined, modelName: b.model ? String(b.model) : undefined }));
            }
            // ── agent functioning live overview ──
            if (p === "/api/agent/functioning" && req.method === "GET") {
                const sessions = rt.db.listSessions({ limit: 30 }).map((s) => ({
                    id: s.id, title: s.title || "Untitled", source: s.source, agent: s.meta?.agent ?? "default",
                    model: s.meta?.model_override?.name ?? rt.cfg.data.model.name, busy: rt.isBusy(s.id), updated_at: s.updated_at,
                }));
                const activeBoard = rt.kanban.boards.active();
                const cards = rt.kanban.list().filter((c) => c.type !== "epic");
                const runningCards = cards.filter((c) => c.status === "running" || rt.kanban.isActive(c.id)).map((c) => ({
                    key: c.key ?? c.id, title: c.title, assignee: c.assignee ?? "local", attempts: c.attempts, active: rt.kanban.isActive(c.id), session_id: c.session_id ?? null,
                }));
                return json(res, 200, {
                    main_model: { name: rt.cfg.data.model.name, provider: rt.cfg.data.model.provider, base_url: rt.cfg.data.model.base_url, api_key_env: rt.cfg.data.model.api_key_env ?? null, has_key: rt.cfg.data.model.api_key_env ? !!rt.cfg.secret(rt.cfg.data.model.api_key_env) : true },
                    swarm_running: swarmJob.active,
                    board: { id: activeBoard.id, name: activeBoard.name, done: cards.filter((c) => c.status === "done").length, total: cards.length, ready: rt.kanban.ready().length, running: runningCards, paused: rt.kanban.paused },
                    sessions_busy: sessions.filter((s) => s.busy),
                    sessions_recent: sessions.slice(0, 10),
                    telemetry: rt.telemetry.snapshot(),
                });
            }
            if (p === "/api/sessions" && req.method === "GET") {
                const archived = url.searchParams.get("archived") === "1";
                return json(res, 200, rt.db.listSessions({ limit: Number(url.searchParams.get("limit")) || 50, archived }).map((s) => ({ id: s.id, title: s.title, source: s.source, updated_at: s.updated_at, created_at: s.created_at, busy: rt.isBusy(s.id), archived: !!s.meta?.archived })));
            }
            if (p === "/api/sessions" && req.method === "POST") {
                const b = await body(req);
                const s = rt.createSession({ source: "web", title: b.title ?? "", cwd: b.cwd || undefined });
                if (b.agent && b.agent !== "default") {
                    try {
                        rt.applyAgent(s.id, String(b.agent));
                    }
                    catch (e) {
                        return json(res, 400, { error: errMsg(e) });
                    }
                }
                return json(res, 200, { id: s.id });
            }
            // ── settings: an allow-listed, type-checked subset of config.yaml ──
            if (p === "/api/settings" && req.method === "GET") {
                return json(res, 200, Object.fromEntries(Object.keys(SETTINGS).map((k) => [k, rt.cfg.get(k)])));
            }
            if (p === "/api/settings" && req.method === "POST") {
                const b = await body(req);
                const changed = [], errors = [];
                for (const [k, raw] of Object.entries(b)) {
                    const spec = SETTINGS[k];
                    if (!spec) {
                        errors.push(`${k}: not a setting`);
                        continue;
                    }
                    const v = coerceSetting(spec, raw);
                    if (v === undefined) {
                        errors.push(`${k}: invalid value ${JSON.stringify(raw)}`);
                        continue;
                    }
                    if (k === "agent.default_cwd" && v && !isDir(String(v).replace(/^~(?=\/|$)/, homedir()))) {
                        errors.push(`${k}: not a folder: ${v}`);
                        continue;
                    }
                    if (JSON.stringify(rt.cfg.get(k)) === JSON.stringify(v))
                        continue;
                    try {
                        rt.cfg.set(k, v);
                        changed.push(k);
                    }
                    catch (e) {
                        errors.push(`${k}: ${errMsg(e)}`);
                    }
                }
                if (changed.some((k) => k.startsWith("model.")))
                    rt.resetProviders();
                return json(res, errors.length && !changed.length ? 400 : 200, { changed, errors });
            }
            // ── agents (config.yaml agents:) ──
            if (p === "/api/agents" && req.method === "GET") {
                return json(res, 200, Object.entries(rt.cfg.data.agents ?? {}).map(([name, d]) => ({
                    name, ...d, has_key: d.model?.api_key_env ? !!rt.cfg.secret(d.model.api_key_env) : true,
                })));
            }
            if (p === "/api/agents" && req.method === "POST") {
                const b = await body(req);
                const name = String(b.name ?? "").trim();
                if (!/^[A-Za-z0-9_-]{1,40}$/.test(name) || name === "default")
                    return json(res, 400, { error: "name: letters, digits, - and _ only (not 'default')" });
                const str = (x) => (typeof x === "string" && x.trim() ? x.trim() : undefined);
                const num = (x) => (x === "" || x === null || x === undefined || !Number.isFinite(Number(x)) ? undefined : Number(x));
                const agents = { ...(rt.cfg.data.agents ?? {}) };
                const prev = agents[b.rename_from || name] ?? {};
                const def = {
                    description: str(b.description), instructions: str(b.instructions),
                    tool_profile: ["slm", "standard", "full"].includes(b.tool_profile) ? b.tool_profile : undefined,
                    tools: Array.isArray(b.tools) ? b.tools.map(String).filter(Boolean) : undefined,
                    personality: str(b.personality), max_iterations: num(b.max_iterations),
                };
                const model = {
                    ...(prev.model ?? {}),
                    name: str(b.model?.name), base_url: str(b.model?.base_url), provider: str(b.model?.provider),
                    temperature: num(b.model?.temperature),
                    ...(b.model && "api_key_env" in b.model ? { api_key_env: str(b.model.api_key_env) } : {}),
                };
                const cleanModel = Object.fromEntries(Object.entries(model).filter(([, v]) => v !== undefined));
                if (Object.keys(cleanModel).length)
                    def.model = cleanModel;
                if (b.swarm && typeof b.swarm === "object") {
                    const sw = {
                        ...(prev.swarm ?? {}),
                        ...(b.swarm.enabled !== undefined ? { enabled: !!b.swarm.enabled } : {}),
                        ...(b.swarm.manager !== undefined ? { manager: !!b.swarm.manager } : {}),
                        ...(b.swarm.max_parallel !== undefined ? { max_parallel: Math.max(1, Math.min(10, Number(b.swarm.max_parallel) || 1)) } : {}),
                        ...(Array.isArray(b.swarm.strengths) ? { strengths: b.swarm.strengths.map(String).map((x) => x.trim()).filter(Boolean) } : {}),
                    };
                    def.swarm = sw;
                }
                else if (prev.swarm) {
                    def.swarm = prev.swarm;
                }
                if (def.tools && !def.tools.length)
                    delete def.tools;
                const unknown = (def.tools ?? []).filter((t) => !rt.tools.get(t));
                if (unknown.length)
                    return json(res, 400, { error: `unknown tool(s): ${unknown.join(", ")}` });
                if (b.rename_from && b.rename_from !== name)
                    delete agents[b.rename_from];
                agents[name] = Object.fromEntries(Object.entries(def).filter(([, v]) => v !== undefined));
                rt.cfg.set("agents", agents);
                return json(res, 200, { name, ...agents[name], has_key: agents[name].model?.api_key_env ? !!rt.cfg.secret(agents[name].model.api_key_env) : true });
            }
            const agm = /^\/api\/agents\/([^/]+)$/.exec(p);
            if (agm && req.method === "DELETE") {
                const agents = { ...(rt.cfg.data.agents ?? {}) };
                delete agents[decodeURIComponent(agm[1])];
                rt.cfg.set("agents", agents);
                return json(res, 200, { ok: true });
            }
            // ── working folders: default for new chats, recent ones, and a folder browser ──
            if (p === "/api/folders" && req.method === "GET") {
                return json(res, 200, { default: rt.defaultCwd(), configured: rt.cfg.data.agent.default_cwd ?? "", start: rt.startCwd, home: homedir(), recent: rt.recentCwds() });
            }
            if (p === "/api/folders/default" && req.method === "POST") {
                const b = await body(req);
                const raw = String(b.path ?? "").trim();
                const dir = raw ? resolve(raw.replace(/^~(?=\/|$)/, homedir())) : "";
                if (dir && !isDir(dir))
                    return json(res, 400, { error: `not a folder: ${dir}` });
                rt.cfg.set("agent.default_cwd", dir);
                return json(res, 200, { default: rt.defaultCwd() });
            }
            if (p === "/api/fs/dirs" && req.method === "GET") {
                const dir = resolve((url.searchParams.get("path") || homedir()).replace(/^~(?=\/|$)/, homedir()));
                if (!isDir(dir))
                    return json(res, 400, { error: `not a folder: ${dir}` });
                let dirs = [];
                try {
                    dirs = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort((a, b) => a.localeCompare(b));
                }
                catch (e) {
                    return json(res, 403, { error: errMsg(e) });
                }
                return json(res, 200, { path: dir, parent: dirname(dir) !== dir ? dirname(dir) : null, dirs: dirs.slice(0, 500) });
            }
            if (p === "/api/fs/mkdir" && req.method === "POST") {
                const b = await body(req);
                const dir = resolve(String(b.path ?? "").trim().replace(/^~(?=\/|$)/, homedir()));
                if (!isDir(dirname(dir)))
                    return json(res, 400, { error: `parent folder does not exist: ${dirname(dir)}` });
                try {
                    mkdirSync(dir, { recursive: false });
                }
                catch (e) {
                    if (e.code !== "EEXIST")
                        return json(res, 400, { error: errMsg(e) });
                }
                return json(res, 200, { path: dir });
            }
            // ── document viewer: a file (or folder) the chat created or names, shown in the web chat ──
            if ((p === "/api/file" || p === "/api/file/raw" || p === "/api/docs") && req.method === "GET") {
                const fsid = url.searchParams.get("session") || null;
                const vsid = fsid && rt.db.getSession(fsid) ? fsid : null;
                if (p === "/api/docs")
                    return json(res, 200, { docs: vsid ? chatDocuments(rt, vsid) : [] });
                let abs, source;
                const want = url.searchParams.get("path") ?? "";
                if (isUrl(want)) { // a Google Doc / Sheet / Slides or a link to a document: shown from a fresh download
                    try {
                        const r = await fetchDocUrl(rt, want);
                        abs = r.path;
                        source = r.source;
                    }
                    catch (e) {
                        return json(res, 502, { error: errMsg(e) });
                    }
                }
                else
                    try {
                        abs = resolveDoc(rt, vsid, want);
                    }
                    catch (e) {
                        return json(res, /not found/.test(errMsg(e)) ? 404 : 403, { error: errMsg(e) });
                    }
                const st = statSync(abs);
                if (p === "/api/file/raw") {
                    if (st.isDirectory())
                        return json(res, 400, { error: "a folder has no raw form" });
                    const ext = extname(abs).toLowerCase(), kind = docKind(abs);
                    const name = basename(abs).replace(/[^\w.-]+/g, "_");
                    const h = { "content-type": MIME[ext] ?? (kind === "text" || kind === "markdown" ? "text/plain; charset=utf-8" : "application/octet-stream"), "content-length": String(st.size), "x-content-type-options": "nosniff", "cache-control": "no-store",
                        "content-disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename="${name}"` };
                    // pages and SVGs the agent wrote run without scripts' access to this origin (and the chat's token)
                    if (kind === "html" || ext === ".svg")
                        h["content-security-policy"] = "sandbox allow-scripts allow-popups; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'";
                    res.writeHead(200, h);
                    createReadStream(abs).pipe(res);
                    return;
                }
                if (st.isDirectory())
                    return json(res, 200, { ...docEntry(abs), entries: listFolder(abs) });
                const e = docEntry(abs), kind = e.kind;
                const out = { ...e, folder: dirname(abs), siblings: source ? [] : listFolder(dirname(abs)).filter((x) => x.kind !== "dir").slice(0, 200), ...(source ? { source } : {}) };
                if (kind === "html")
                    out.site = `api/site/${siteKey(dirname(abs))}/${encodeURIComponent(basename(abs))}`;
                if (kind === "image" || kind === "pdf")
                    return json(res, 200, out);
                const MAX = kind === "office" ? 40e6 : 3e6;
                if (st.size > MAX)
                    return json(res, 200, { ...out, tooLarge: true });
                const buf = readFileSync(abs);
                if (kind === "office" || kind === "table") {
                    try {
                        const c = await convertToMarkdown(abs, buf);
                        return json(res, 200, { ...out, markdown: c.markdown, warnings: c.warnings });
                    }
                    catch (err) {
                        return json(res, 200, { ...out, error: errMsg(err) });
                    }
                }
                if (buf.subarray(0, 4096).includes(0))
                    return json(res, 200, { ...out, kind: "binary" });
                return json(res, 200, { ...out, content: buf.toString("utf8") });
            }
            // ── browser choice for the browser_* tools ──
            if (p === "/api/browsers" && req.method === "GET") {
                return json(res, 200, { current: currentBrowserId(rt), browsers: detectBrowsers() });
            }
            if (p === "/api/browsers" && req.method === "POST") {
                const b = await body(req);
                const choice = detectBrowsers().find((x) => x.id === b.id);
                if (!choice)
                    return json(res, 404, { error: `unknown browser ${b.id}` });
                if (!choice.supported)
                    return json(res, 400, { error: `${choice.label}: ${choice.note ?? "not supported"}` });
                for (const [k, v] of Object.entries(choice.set))
                    rt.cfg.set(`browser.${k}`, v);
                await resetBrowsers();
                return json(res, 200, { current: choice.id });
            }
            if (p === "/api/browsers/test" && req.method === "POST") {
                try {
                    return json(res, 200, { ok: true, message: await testBrowser(rt) });
                }
                catch (e) {
                    return json(res, 200, { ok: false, message: errMsg(e) });
                }
            }
            // ── tools: every registered tool with its state (auto | always | on_demand | off) ──
            if (p === "/api/tools" && req.method === "GET") {
                const tc = rt.cfg.data.tools;
                const state = (name, set) => tc.disabled.includes(name) ? "off" : (tc.deferred ?? []).includes(name) ? "on_demand" : ((tc.enabled ?? []).includes(name) || (tc.enabled ?? []).includes(set)) ? "always" : "auto";
                return json(res, 200, rt.tools.all().map((t) => {
                    let why;
                    try {
                        const a = t.available?.(rt);
                        if (typeof a === "string")
                            why = a;
                        else if (a === false)
                            why = "not available on this machine";
                    }
                    catch (e) {
                        why = errMsg(e);
                    }
                    if (rt.cfg.policy?.disable_tools?.includes(t.name))
                        why = "disabled by administrator policy";
                    return { name: t.name, toolset: t.toolset, tier: t.tier ?? "standard", description: t.description, deferred: !!t.deferred, mcp: t.toolset.startsWith("mcp:"), state: state(t.name, t.toolset), unavailable: why };
                }).sort((a, b) => a.toolset.localeCompare(b.toolset) || a.name.localeCompare(b.name)));
            }
            if (p === "/api/tools/state" && req.method === "POST") {
                const b = await body(req);
                const name = String(b.name ?? ""), st = String(b.state ?? "");
                if (!rt.tools.get(name))
                    return json(res, 404, { error: `no tool ${name}` });
                if (!["auto", "always", "on_demand", "off"].includes(st))
                    return json(res, 400, { error: "state: auto | always | on_demand | off" });
                const tc = rt.cfg.data.tools;
                const without = (l) => (l ?? []).filter((x) => x !== name);
                rt.cfg.set("tools.disabled", st === "off" ? [...without(tc.disabled), name] : without(tc.disabled));
                rt.cfg.set("tools.deferred", st === "on_demand" ? [...without(tc.deferred), name] : without(tc.deferred));
                rt.cfg.set("tools.enabled", st === "always" ? [...without(tc.enabled), name] : without(tc.enabled));
                // tool lists are fixed per chat (prompt-cache stability): optionally re-apply to the chat the user is in
                if (b.session && rt.db.getSession(String(b.session)) && !rt.isBusy(String(b.session)))
                    rt.refreshSystemPrompt(String(b.session));
                return json(res, 200, { name, state: st });
            }
            const sm = /^\/api\/sessions\/([^/]+)(\/[a-z]+)?$/.exec(p);
            if (sm) {
                const sid = decodeURIComponent(sm[1]);
                const sub = sm[2] ?? "";
                const s = rt.db.getSession(sid);
                if (!s)
                    return json(res, 404, { error: "no such session" });
                if (!sub && req.method === "GET") {
                    return json(res, 200, {
                        session: { ...s, system_prompt: undefined }, busy: rt.isBusy(sid), cwd: rt.sessionCwd(sid), model: rt.providerFor(sid).model,
                        messages: rt.db.getMessages(sid).map((m) => ({ id: m.id, role: m.role, content: m.content, tool_calls: m.tool_calls, tool_call_id: m.tool_call_id, name: m.name, created_at: m.created_at, meta: m.meta ? { source: m.meta.source, compression_summary: m.meta.compression_summary } : undefined })),
                        todos: rt.db.getMeta(`todo:${sid}`) ?? [], goal: rt.db.getMeta(goalKey(sid)), loop: rt.db.getMeta(loopKey(sid)), heartbeat: rt.db.getMeta(heartbeatKey(sid)),
                        approvals: rt.approvals.list(sid), clarify: rt.pendingClarify(sid),
                    });
                }
                if (!sub && req.method === "DELETE") {
                    // the chat and everything it started (pipeline documents, subagents); a running pipeline stops
                    for (const id of rt.db.sessionTree(sid).reverse()) {
                        rt.interrupt(id, true);
                        if (rt.pipelines.get(id)?.status === "active" || rt.pipelines.get(id)?.status === "paused")
                            rt.pipelines.setStatus(id, "stopped");
                        for (const k of [`todo:${id}`, `goal:${id}`, `pipeline:${id}`, `stats_ctx:${id}`])
                            rt.db.deleteMeta(k);
                        rt.db.deleteSession(id);
                    }
                    return json(res, 200, { ok: true });
                }
                if (sub === "/mode" && req.method === "POST") {
                    const b = await body(req);
                    if (b.mode !== "agent" && b.mode !== "rag")
                        return json(res, 400, { error: "mode must be agent or rag" });
                    rt.setMode(sid, b.mode);
                    return json(res, 200, { ok: true, mode: b.mode });
                }
                if (sub === "/archive" && req.method === "POST") {
                    const b = await body(req);
                    const on = b.archived !== false;
                    rt.db.updateSession(sid, { meta: { ...(s.meta ?? {}), archived: on } });
                    return json(res, 200, { ok: true, archived: on });
                }
                if (sub === "/messages" && req.method === "POST") {
                    const b = await body(req);
                    const text = String(b.text ?? "").trim();
                    if (!text)
                        return json(res, 400, { error: "empty message" });
                    const pre = await runInputPrefix(text, { rt, sid, source: "web" });
                    if (pre)
                        return json(res, 200, { command: true, ...pre });
                    if (looksLikeCommand(text, rt)) {
                        const r = await runCommand(text, { rt, sid, source: "web" });
                        if (r?.send)
                            void rt.send(r.switchTo ?? sid, r.send, { source: "web" });
                        return json(res, 200, { command: true, ...r });
                    }
                    const { text: refs, images } = await expandReferences(rt, text, rt.sessionCwd(sid));
                    const expanded = barePathHint(refs, rt.sessionCwd(sid));
                    const allImages = [...images, ...(Array.isArray(b.images) ? b.images.filter((x) => typeof x === "string" && x.startsWith("data:image/")) : [])];
                    const queued = rt.isBusy(sid);
                    void rt.send(sid, expanded, { source: "web", images: allImages });
                    return json(res, 202, { queued });
                }
                if (sub === "/cwd" && req.method === "POST") {
                    const b = await body(req);
                    const dir = resolve(String(b.path ?? "").trim().replace(/^~(?=\/|$)/, homedir()));
                    if (!isDir(dir))
                        return json(res, 400, { error: `not a folder: ${dir}` });
                    rt.setSessionCwd(sid, dir, { remember: true });
                    if (b.default)
                        rt.cfg.set("agent.default_cwd", dir);
                    return json(res, 200, { cwd: rt.sessionCwd(sid), default: rt.defaultCwd() });
                }
                if (sub === "/interrupt" && req.method === "POST") {
                    const b = await body(req);
                    return json(res, 200, { interrupted: rt.interrupt(sid, !!b.clear) });
                }
                if (sub === "/steer" && req.method === "POST") {
                    const b = await body(req);
                    return json(res, 200, { result: rt.steer(sid, String(b.text ?? "")) });
                }
            }
            const am = /^\/api\/approvals\/([^/]+)$/.exec(p);
            if (am && req.method === "POST") {
                const b = await body(req);
                return json(res, 200, { ok: rt.approvals.respond(am[1], b.decision ?? "deny") });
            }
            const cm = /^\/api\/clarify\/([^/]+)$/.exec(p);
            if (cm && req.method === "POST") {
                const b = await body(req);
                return json(res, 200, { ok: rt.respondClarify(cm[1], b.answer ?? null) });
            }
            if (p === "/api/cron")
                return json(res, 200, rt.cron.list());
            // ── RAG bot: shared documents converted to markdown ──
            if (p === "/api/rag/docs" && req.method === "GET")
                return json(res, 200, { docs: rt.rag.list() });
            if (p === "/api/rag/docs" && req.method === "POST") {
                const b = await body(req, 80 * 1024 * 1024);
                const name = String(b.name ?? "").trim();
                if (!name || typeof b.data !== "string")
                    return json(res, 400, { error: "name and base64 data are required" });
                try {
                    return json(res, 200, { doc: await rt.rag.add(name, Buffer.from(b.data, "base64")) });
                }
                catch (e) {
                    return json(res, 422, { error: errMsg(e), name });
                }
            }
            const rdm = /^\/api\/rag\/docs\/([^/]+)(\/markdown)?$/.exec(p);
            if (rdm && req.method === "DELETE" && !rdm[2])
                return json(res, 200, { ok: rt.rag.remove(decodeURIComponent(rdm[1])) });
            if (rdm && rdm[2] && req.method === "GET") {
                const md = rt.rag.markdown(decodeURIComponent(rdm[1])), doc = rt.rag.get(decodeURIComponent(rdm[1]));
                if (md === null || !doc)
                    return json(res, 404, { error: "no such document" });
                res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "content-disposition": `inline; filename="${doc.name.replace(/[^\w.-]+/g, "_")}.md"`, "x-content-type-options": "nosniff" });
                res.end(md);
                return;
            }
            if (p === "/api/rag/search" && req.method === "GET")
                return json(res, 200, { hits: rt.rag.search(url.searchParams.get("q") ?? "", 8) });
            if (p.startsWith("/api/guides")) {
                const G = await import("../guides/workspace.js");
                const GD = await import("../guides/draft.js");
                const ws = (dir) => { const d = String(dir ?? ""); if (!G.listWorkspaces(rt.home).some((w) => w.dir === d))
                    throw new Error("not a registered guide workspace: " + d); return d; };
                const q = (k) => url.searchParams.get(k);
                try {
                    if (p === "/api/guides" && req.method === "GET")
                        return json(res, 200, { workspaces: G.listWorkspaces(rt.home) });
                    if (p === "/api/guides" && req.method === "POST") {
                        const b = await body(req);
                        const st = G.addWorkspace(rt.home, String(b.dir ?? ""), b.source ? String(b.source) : undefined, b.name ? String(b.name) : undefined);
                        // a new guide gets an AI draft of its settings straight away, for the user to review (draft: false skips it)
                        const draft = b.draft === false || !st.source ? null : GD.startDraft(rt.cfg, String(b.dir), st, Array.isArray(b.agents) ? b.agents.map(String) : undefined);
                        return json(res, 200, { settings: st, draft });
                    }
                    if (p === "/api/guides/draft" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        return json(res, 200, { draft: GD.startDraft(rt.cfg, d, G.load(d), Array.isArray(b.agents) ? b.agents.map(String) : undefined) });
                    }
                    if (p === "/api/guides/draft/recheck" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        return json(res, 200, { draft: GD.recheck(d, G.load(d)) });
                    }
                    if (p === "/api/guides/draft" && req.method === "GET") {
                        const d = ws(q("dir"));
                        return json(res, 200, { draft: GD.readDraft(d), agents: Object.keys(rt.cfg.data.agents ?? {}) });
                    }
                    if (p === "/api/guides/settings" && req.method === "GET") {
                        const d = ws(q("dir"));
                        return json(res, 200, { dir: d, settings: G.load(d), defaults: G.defaults() });
                    }
                    if (p === "/api/guides/settings" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        return json(res, 200, { settings: G.save(d, b.settings) });
                    }
                    if (p === "/api/guides/propose" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        const s = G.load(d);
                        const pr = G.propose(s);
                        if (b.apply)
                            G.save(d, { ...s, sections: pr.sections.map(({ facts, estFacts, words, why, registryGaps, ...x }) => x) });
                        return json(res, 200, { ...pr, applied: !!b.apply });
                    }
                    if (p === "/api/guides/reorganize" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        return json(res, 200, G.reorganize(d, G.load(d)));
                    }
                    if (p === "/api/guides/overview" && req.method === "GET") {
                        const d = ws(q("dir"));
                        const s = G.load(d);
                        const sections = [];
                        for (const sec of s.sections)
                            sections.push({ ...sec, coverage: await G.coverage(s, sec), scores: sec.rounds.map((r) => G.readScores(r.name, r.scores)) });
                        const ch = G.chapters(s);
                        return json(res, 200, { dir: d, settings: s, sections, leftOut: ch.filter((c) => c.leftOut).map((c) => ({ title: c.title, why: c.leftOut, words: c.words })), unassigned: ch.filter((c) => !c.leftOut && !s.sections.some((x) => x.chapters.includes(c.title))).map((c) => ({ title: c.title, kind: c.kind, words: c.words, facts: c.facts })), chapters: ch.length });
                    }
                    if (p === "/api/guides/discover" && req.method === "POST") {
                        const b = await body(req);
                        ws(b.dir);
                        return json(res, 200, { rounds: G.discoverRounds(String(b.root ?? "")) });
                    }
                    if (p === "/api/guides/datasets" && req.method === "POST") {
                        const b = await body(req);
                        const d = ws(b.dir);
                        return json(res, 200, { jobs: G.createDatasets(d, G.load(d), { sections: Array.isArray(b.sections) ? b.sections : undefined, dryRun: !!b.dry_run }) });
                    }
                    if (p === "/api/guides/jobs" && req.method === "GET")
                        return json(res, 200, { jobs: G.listJobs().map((j) => ({ ...j, tail: G.tailLog(j.log, 8) })) });
                    return json(res, 404, { error: "unknown guides route" });
                }
                catch (e) {
                    return json(res, 400, { error: String(e?.message ?? e) });
                }
            }
            if (p === "/api/boards/all" && req.method === "GET")
                return json(res, 200, (await import("./boards-dashboard.js")).allBoards(rt.home));
            if (p === "/api/kanban")
                return json(res, 200, rt.kanban.list());
            if (p === "/api/swarm/events" && req.method === "GET") {
                // the swarm timeline of a board's project (<project>/.stitap/swarm.jsonl) as server-sent events, then new lines as they come
                const K = rt.kanban;
                const bref = url.searchParams.get("board");
                const bid = bref ? (K.boards.list({ archived: "all" }).find((b) => b.name === bref || b.id === bref)?.id) : K.boards.activeId();
                const cwd = K.list(undefined, bid).find((c) => c.cwd)?.cwd ?? K.boards.projectOf(bid) ?? "";
                const file = cwd ? join(cwd, ".stitap", "swarm.jsonl") : "";
                res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
                let pos = 0;
                const pump = () => {
                    if (!file || !existsSync(file))
                        return;
                    const size = statSync(file).size;
                    if (size <= pos)
                        return;
                    const text = readFileSync(file).subarray(pos).toString("utf8");
                    const nl = text.lastIndexOf("\n");
                    if (nl < 0)
                        return;
                    pos += Buffer.byteLength(text.slice(0, nl + 1));
                    for (const l of text.slice(0, nl).split("\n"))
                        if (l.trim())
                            res.write(`data: ${l}\n\n`);
                };
                pump();
                if (!pos)
                    res.write(": connected\n\n");
                const t = setInterval(pump, 800);
                req.on("close", () => clearInterval(t));
                return;
            }
            if (p === "/api/swarm/status" && req.method === "GET") {
                const board = rt.kanban.boards.active();
                const agents = allSwarmAgentDefs(rt).map((a) => ({ ...a, last_probe: lastProbes.get(a.name) ?? null }));
                const mode = swarmJob.active ? "swarm" : (agents.some((a) => a.enabled) && rt.cfg.data.kanban.workers > 1 ? "swarm_ready" : "single");
                return json(res, 200, {
                    mode, running: swarmJob.active, startedAt: swarmJob.startedAt ?? null,
                    board: swarmJob.board ?? board.name, activeBoard: board,
                    workers: rt.cfg.data.kanban.workers, worktrees: rt.cfg.data.kanban.worktrees, paused: rt.kanban.paused,
                    lastResult: swarmJob.lastResult ?? null, lastError: swarmJob.lastError ?? null, agents,
                });
            }
            if (p === "/api/swarm/probe" && req.method === "POST") {
                const b = await body(req);
                try {
                    const only = Array.isArray(b.agents) ? b.agents.map(String).filter(Boolean) : undefined;
                    const results = await testSwarmAgents(rt, { only, prompt: typeof b.prompt === "string" ? b.prompt : undefined, timeoutMs: b.timeout_ms ? Number(b.timeout_ms) : undefined });
                    for (const r of results)
                        lastProbes.set(r.name, r);
                    return json(res, 200, { at: Date.now(), results });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/swarm/agent" && req.method === "POST") {
                const b = await body(req);
                const name = String(b.name ?? "").trim();
                const agents = { ...(rt.cfg.data.agents ?? {}) };
                if (!name || !agents[name])
                    return json(res, 404, { error: `no agent "${name}"` });
                const cur = agents[name];
                const sw = { ...(cur.swarm ?? { strengths: ["general"], max_parallel: 1 }) };
                if (b.enabled !== undefined)
                    sw.enabled = !!b.enabled;
                if (b.max_parallel !== undefined)
                    sw.max_parallel = Math.max(1, Math.min(10, Number(b.max_parallel) || 1));
                if (Array.isArray(b.strengths))
                    sw.strengths = b.strengths.map(String).map((x) => x.trim()).filter(Boolean);
                agents[name] = { ...cur, swarm: sw };
                rt.cfg.set("agents", agents);
                return json(res, 200, { ok: true, agent: { name, ...agents[name] } });
            }
            if (p === "/api/swarm/stop" && req.method === "POST") {
                if (swarmJob.abort)
                    swarmJob.abort.abort();
                swarmJob.active = false;
                const stopped = rt.kanban.stopAll();
                return json(res, 200, { ok: true, stopped });
            }
            if (p === "/api/swarm/mode" && req.method === "POST") {
                const b = await body(req);
                const mode = b.mode === "swarm" ? "swarm" : b.mode === "single" ? "single" : "";
                if (!mode)
                    return json(res, 400, { error: "mode must be 'single' or 'swarm'" });
                if (mode === "single") {
                    if (swarmJob.abort)
                        swarmJob.abort.abort();
                    swarmJob.active = false;
                    rt.kanban.stopAll();
                    rt.cfg.set("kanban.workers", 1);
                    rt.cfg.set("kanban.worktrees", false);
                    if (b.clear_assignees !== false) {
                        for (const c of rt.kanban.list())
                            if (c.status !== "done" && c.assignee)
                                rt.kanban.update(c.id, { assignee: undefined }, { by: "user", reason: "switched to single-agent mode" });
                    }
                    rt.kanban.setPaused(false);
                    const dispatched = b.dispatch === false ? 0 : await rt.kanban.tick();
                    return json(res, 200, { ok: true, mode: "single", workers: 1, worktrees: false, dispatched });
                }
                if (swarmJob.active)
                    return json(res, 409, { error: "swarm is already running" });
                const targetBoard = typeof b.board === "string" && b.board.trim() ? (rt.kanban.boards.get(b.board.trim()) ?? rt.kanban.boards.active()) : rt.kanban.boards.active();
                const boardSel = (targetBoard.agents ?? []).filter((x) => x !== "default");
                const only = Array.isArray(b.agents) ? b.agents.map(String).filter(Boolean) : (boardSel.length && !targetBoard.use_free_agents ? boardSel : undefined);
                const avail = allSwarmAgentDefs(rt);
                const picked = only?.length ? avail.filter((a) => only.includes(a.name)) : avail.filter((a) => a.enabled);
                if (!picked.length)
                    return json(res, 400, { error: "no enabled swarm agents; enable at least one agent first" });
                if (only?.length) {
                    const agents = { ...(rt.cfg.data.agents ?? {}) };
                    for (const n of only)
                        if (agents[n]?.swarm)
                            agents[n] = { ...agents[n], swarm: { ...agents[n].swarm, enabled: true } };
                    rt.cfg.set("agents", agents);
                }
                const workers = Math.max(1, Math.min(30, Number(b.workers) || picked.reduce((n, a) => n + a.max_parallel, 0)));
                rt.cfg.set("kanban.workers", workers);
                rt.cfg.set("kanban.worktrees", b.worktrees !== false);
                rt.kanban.setPaused(false);
                const ac = new AbortController();
                const boardName = typeof b.board === "string" && b.board.trim() ? b.board.trim() : rt.kanban.boards.active().name;
                const projDir = swarmProjectDir(rt.kanban, typeof b.project === "string" && b.project.trim() ? b.project.trim() : undefined);
                if (resolve(projDir) === resolve(homedir()) && rt.defaultCwd() === homedir()) {
                    return json(res, 400, { error: "Active board has no project folder or cards with a workspace directory yet; set a project folder or add a card before starting Swarm." });
                }
                const safeProj = resolve(projDir) === resolve(homedir()) ? rt.defaultCwd() : projDir;
                swarmJob.active = true;
                swarmJob.abort = ac;
                swarmJob.startedAt = Date.now();
                swarmJob.board = boardName;
                swarmJob.agents = picked.map((a) => a.name);
                swarmJob.lastError = undefined;
                swarmJob.lastResult = undefined;
                void runSwarm(rt, { board: boardName, project: safeProj, only: picked.map((a) => a.name), max: workers, signal: ac.signal, log: (l) => log.info(l) })
                    .then((r) => { swarmJob.lastResult = r; })
                    .catch((e) => { swarmJob.lastError = errMsg(e); log.error(`swarm error: ${swarmJob.lastError}`); })
                    .finally(() => { swarmJob.active = false; if (swarmJob.abort === ac)
                    swarmJob.abort = undefined; });
                return json(res, 200, { ok: true, mode: "swarm", started: true, board: boardName, workers, agents: picked.map((a) => a.name) });
            }
            if (p === "/api/kanban/board" && req.method === "GET")
                return json(res, 200, boardSummary(rt, url.searchParams.get("board") ?? undefined));
            if (p === "/api/kanban/live" && req.method === "GET") {
                const K = rt.kanban, max = rt.cfg.data.kanban.max_attempts ?? 5;
                const cards = K.list();
                const working = cards.filter((c) => (c.status === "running" || K.isActive(c.id)) && c.type !== "epic").map((c) => {
                    const act = activity(rt, c.session_id ?? undefined, 6);
                    const last = [...act].reverse().find((m) => m.tools.length || m.role === "tool");
                    return { key: c.key ?? c.id, title: c.title, attempts: c.attempts, max, active: K.isActive(c.id), session_id: c.session_id ?? null, last: last?.text ?? "", last_at: last?.at ?? 0 };
                });
                const count = (st) => cards.filter((c) => c.status === st && c.type !== "epic").length;
                const recent = cards.flatMap((c) => (c.history ?? []).map((h) => ({ at: h.at, key: c.key ?? c.id, title: c.title, to: h.to, reason: h.reason ?? "", attempts: c.attempts, commit: c.commits?.at(-1)?.hash?.slice(0, 8) ?? "" }))).sort((a, b) => b.at - a.at).slice(0, 12);
                return json(res, 200, { enabled: rt.cfg.data.kanban.enabled, paused: K.paused, recent, board: K.boards.activeId(), working, ready: K.ready().length, blocked: count("blocked"), done: count("done"), total: cards.filter((c) => c.type !== "epic").length, now: Date.now() });
            }
            if (p === "/api/kanban/dispatch" && req.method === "POST") {
                rt.kanban.setPaused(false);
                return json(res, 200, { dispatched: await rt.kanban.tick() });
            }
            if (p === "/api/kanban/stop" && req.method === "POST")
                return json(res, 200, { stopped: rt.kanban.stopAll() });
            if (p === "/api/kanban/resume" && req.method === "POST") {
                rt.kanban.setPaused(false);
                const r = rt.kanban.recover();
                return json(res, 200, { requeued: r.length, dispatched: await rt.kanban.tick() });
            }
            if (p === "/api/kanban/enrich" && req.method === "POST") {
                const b = await body(req);
                try {
                    const r = await enrichBoard(rt, { board: b.board });
                    return json(res, 200, { ok: true, ...r, text: describeEnrich(r) });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/kanban/design" && req.method === "POST") {
                const b = await body(req);
                try {
                    if (!b.source)
                        return json(res, 400, { error: "source is required: a design file, folder or http(s) URL" });
                    if (!b.project)
                        return json(res, 400, { error: "project is required: the folder the work happens in" });
                    const job = startDesignJob(rt, { source: String(b.source), project: String(b.project), board: b.board || undefined, research: b.research !== false, priorArt: b.prior_art === false ? false : undefined,
                        maxSearches: b.searches !== undefined && b.searches !== "" ? Number(b.searches) : undefined, storiesPerEpic: b.stories !== undefined && b.stories !== "" ? Number(b.stories) : undefined });
                    return json(res, 200, { ok: true, job });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/kanban/design/stop" && req.method === "POST") {
                const b = await body(req);
                return json(res, 200, { ok: stopDesignJob(b.id || undefined) });
            }
            const kdj = /^\/api\/kanban\/design(?:\/([^/]+))?$/.exec(p);
            if (kdj && req.method === "GET") {
                const j = designJob(rt, kdj[1] ? decodeURIComponent(kdj[1]) : undefined);
                return json(res, 200, { job: j });
            }
            /** typed confirmations: capitals, extra spaces and curly quotes from phone keyboards do not matter */
            const sameName = (typed, name) => { const norm = (v) => v.normalize("NFKC").replace(/[“”‘’"']/g, "").replace(/\s+/g, " ").trim().toLowerCase(); return typeof typed === "string" && norm(typed) === norm(name); };
            if (p === "/api/kanban/projects" && req.method === "GET")
                return json(res, 200, { active: rt.kanban.projects.active()?.id ?? null, projects: rt.kanban.projects.list({ archived: "all" }) });
            if (p === "/api/kanban/projects" && req.method === "POST") {
                const b = await body(req);
                const P = rt.kanban.projects;
                try {
                    const ref = String(b.project ?? "");
                    switch (b.action) {
                        case "new": {
                            const x = P.create(String(b.name ?? ""), { description: b.description, folders: Array.isArray(b.folders) ? b.folders : b.path ? [{ name: b.folder || "code", path: b.path }] : [], boards: Array.isArray(b.boards) ? b.boards : [] });
                            const u = b.use !== false ? P.use(x.id) : null;
                            return json(res, 200, { ok: true, project: x, board: u?.board ?? null });
                        }
                        case "update": return json(res, 200, { ok: true, project: P.update(ref, { name: b.name, description: b.description }) });
                        case "use": return json(res, 200, { ok: true, ...P.use(ref) });
                        case "archive": return json(res, 200, { ok: true, project: P.archive(ref) });
                        case "unarchive": return json(res, 200, { ok: true, project: P.unarchive(ref) });
                        case "delete": {
                            const x = P.get(ref);
                            if (!x || !sameName(b.confirm, x.name))
                                return json(res, 400, { error: "type the project name to confirm" });
                            return json(res, 200, { ok: true, ...P.delete(x.id, { deleteBoards: !!b.delete_boards }) });
                        }
                        case "folder_add": return json(res, 200, { ok: true, project: P.addFolder(ref, { name: String(b.folder ?? ""), path: String(b.path ?? ""), primary: !!b.primary, note: b.note }) });
                        case "folder_update": return json(res, 200, { ok: true, project: P.updateFolder(ref, String(b.folder ?? ""), { path: b.path, new_name: b.new_name, primary: b.primary, note: b.note }) });
                        case "folder_remove": return json(res, 200, { ok: true, project: P.removeFolder(ref, String(b.folder ?? "")) });
                        case "attach": return json(res, 200, { ok: true, board: P.attach(String(b.board ?? ""), ref) });
                        default: return json(res, 400, { error: "unknown action" });
                    }
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/kanban/boards" && req.method === "GET")
                return json(res, 200, { active: rt.kanban.boards.activeId(), boards: rt.kanban.boards.list({ archived: "all" }) });
            if (p === "/api/kanban/boards" && req.method === "POST") {
                const b = await body(req);
                const B = rt.kanban.boards;
                try {
                    switch (b.action) {
                        case "new": {
                            const x = B.create(String(b.name ?? ""), b.description, b.project || undefined);
                            if (b.use !== false)
                                B.use(x.id);
                            return json(res, 200, { ok: true, board: x });
                        }
                        case "project": return json(res, 200, { ok: true, board: B.setProject(String(b.board ?? ""), String(b.project ?? "")) });
                        case "update": return json(res, 200, { ok: true, board: B.update(String(b.board ?? ""), { name: b.name, description: b.description, project: b.project, project_id: b.project_id }) });
                        case "use": return json(res, 200, { ok: true, board: B.use(String(b.board ?? "")) });
                        case "rename": return json(res, 200, { ok: true, board: B.rename(String(b.board ?? ""), String(b.name ?? "")) });
                        case "archive": return json(res, 200, { ok: true, board: B.archive(String(b.board ?? "")) });
                        case "unarchive": return json(res, 200, { ok: true, board: B.unarchive(String(b.board ?? "")) });
                        case "save": return json(res, 200, { ok: true, file: B.save(String(b.board ?? "")) });
                        case "clear": {
                            const x = B.get(String(b.board ?? ""));
                            if (!x || !sameName(b.confirm, x.name))
                                return json(res, 400, { error: "type the board name to confirm" });
                            return json(res, 200, { ok: true, ...B.clear(x.id) });
                        }
                        case "delete": {
                            const x = B.get(String(b.board ?? ""));
                            if (!x || !sameName(b.confirm, x.name))
                                return json(res, 400, { error: "type the board name to confirm" });
                            return json(res, 200, { ok: true, ...B.delete(x.id) });
                        }
                        case "move": return json(res, 200, { ok: true, moved: B.move(Array.isArray(b.keys) ? b.keys : [], String(b.to ?? "")) });
                        case "approve": {
                            const r = B.approve(String(b.board ?? ""), { keys: Array.isArray(b.keys) ? b.keys : undefined });
                            const dispatched = b.run && r.approved.length ? (rt.kanban.setPaused(false), await rt.kanban.tick()) : 0;
                            return json(res, 200, { ok: true, ...r, dispatched });
                        }
                        case "agents": return json(res, 200, { ok: true, board: B.setAgents(String(b.board ?? ""), { agents: Array.isArray(b.agents) ? b.agents.map(String) : undefined, use_free_agents: b.use_free_agents !== undefined ? !!b.use_free_agents : undefined }) });
                        default: return json(res, 400, { error: "unknown action" });
                    }
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/kanban/board-agents" && req.method === "POST") {
                const b = await body(req);
                const K = rt.kanban;
                try {
                    const ref = String(b.board ?? "") || K.boards.activeId();
                    const cur = K.boards.get(ref);
                    if (!cur)
                        return json(res, 404, { error: `no board "${ref}"` });
                    const nextBoard = (b.agents !== undefined || b.use_free_agents !== undefined)
                        ? K.boards.setAgents(cur.id, {
                            agents: Array.isArray(b.agents) ? b.agents.map(String) : undefined,
                            use_free_agents: b.use_free_agents !== undefined ? !!b.use_free_agents : undefined,
                        })
                        : cur;
                    const shouldAssign = b.assign !== undefined ? !!b.assign : !!(b.only_free || b.reassign);
                    const allocation = shouldAssign
                        ? K.allocateModelsForBoard(nextBoard.id, { reassign: !!b.reassign, onlyFree: !!b.only_free })
                        : null;
                    let dispatched = 0;
                    if (b.dispatch) {
                        K.boards.use(nextBoard.id);
                        K.setPaused(false);
                        dispatched = await K.tick();
                    }
                    return json(res, 200, { ok: true, board: nextBoard, allocation, dispatched, summary: boardSummary(rt, nextBoard.id) });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            const klk = /^\/api\/kanban\/card\/([^/]+)\/(link|unlink)$/.exec(p);
            if (klk && req.method === "POST") {
                const b = await body(req);
                try {
                    if (klk[2] === "link") {
                        const r = rt.kanban.boards.link(decodeURIComponent(klk[1]), String(b.type ?? "relates to"), String(b.to ?? ""));
                        return json(res, 200, { ok: true, link: r });
                    }
                    return json(res, 200, { ok: true, removed: rt.kanban.boards.unlink(decodeURIComponent(klk[1]), String(b.to ?? ""), b.type) });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            const kev = /^\/api\/kanban\/evidence\/([^/]+)\/(.+)$/.exec(p);
            if (kev && req.method === "GET") {
                const f = evidenceFile(rt, decodeURIComponent(kev[1]), decodeURIComponent(kev[2]));
                if (!f)
                    return json(res, 404, { error: "not found" });
                res.writeHead(200, { "content-type": f.type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
                res.end(f.data);
                return;
            }
            // ── story review (Kanban tab, made for a phone): tick to approve, comment, let the agent apply the comments ──
            if (p === "/api/kanban/review" && req.method === "GET") {
                try {
                    return json(res, 200, reviewData(rt, url.searchParams.get("board") ?? undefined));
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (p === "/api/kanban/review" && req.method === "POST") {
                const b = await body(req);
                try {
                    const board = String(b.board ?? "") || rt.kanban.boards.activeId();
                    const keys = (Array.isArray(b.keys) ? b.keys : []).map((k) => String(k)).slice(0, 500);
                    switch (b.action) {
                        case "approve":
                        case "unapprove": return json(res, 200, { ok: true, ...setApproval(rt, board, keys, b.action === "approve") });
                        case "comment": {
                            const text = String(b.text ?? "").trim().slice(0, 5000);
                            if (!text)
                                return json(res, 400, { error: "empty comment" });
                            const c = rt.kanban.comment(String(b.key ?? ""), text, "user", b.reply_to || undefined);
                            return json(res, 200, { ok: true, comments: c.comments.length });
                        }
                        case "talk": return json(res, 200, { ok: true, ...talkAboutStory(rt, String(b.key ?? "")) });
                        case "apply": return json(res, 200, { ok: true, ...(await applyFeedback(rt, board)) });
                        case "run": {
                            // only what the reviewer ticked runs: the board becomes the active one and the workers start
                            rt.kanban.boards.use(board);
                            rt.kanban.setPaused(false);
                            return json(res, 200, { ok: true, dispatched: await rt.kanban.tick() });
                        }
                        default: return json(res, 400, { error: "unknown action" });
                    }
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            const kcm = /^\/api\/kanban\/card\/([^/]+)\/comment$/.exec(p);
            if (kcm && req.method === "POST") {
                const b = await body(req);
                try {
                    rt.kanban.comment(decodeURIComponent(kcm[1]), String(b.text ?? "").slice(0, 5000), "user", b.reply_to || undefined);
                    return json(res, 200, { ok: true });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            const kc = /^\/api\/kanban\/card\/([^/]+)$/.exec(p);
            if (p === "/api/kanban/cards" && req.method === "POST") {
                const b = await body(req);
                const K = rt.kanban;
                try {
                    const board = b.board ? K.boards.get(String(b.board)) : null;
                    if (b.board && !board)
                        return json(res, 404, { error: `no board "${b.board}"` });
                    const lines = (v) => (Array.isArray(v) ? v : String(v ?? "").split("\n")).map((x) => String(x).trim()).filter(Boolean);
                    const c = K.create({ title: String(b.title ?? "").trim().slice(0, 200) || "untitled", body: typeof b.body === "string" ? b.body.slice(0, 20000) : "", type: ["epic", "task", "bug"].includes(b.type) ? b.type : "task",
                        parent: b.parent || undefined, test_cmd: typeof b.test_cmd === "string" && b.test_cmd.trim() ? b.test_cmd.trim() : undefined, acceptance: lines(b.acceptance), folder: b.folder || undefined,
                        status: b.status === "ready" ? "ready" : "backlog", ...(board ? { board: board.id } : {}) });
                    return json(res, 200, { ok: true, card: c });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (kc && req.method === "DELETE") {
                const K = rt.kanban, c = K.get(decodeURIComponent(kc[1]));
                if (!c)
                    return json(res, 404, { error: "no such card" });
                if (K.isActive(c.id))
                    return json(res, 409, { error: "a worker is on this ticket; stop it first" });
                const kids = c.type === "epic" ? K.listAll().filter((x) => x.parent === c.key) : [];
                for (const k of kids)
                    K.removeCard(k.id);
                K.removeCard(c.id);
                return json(res, 200, { ok: true, removed: 1 + kids.length });
            }
            if (kc && (req.method === "PATCH" || req.method === "POST")) {
                // review edits from the board: text fields and lists only; status moves go through approve / the workers
                const b = await body(req);
                const K = rt.kanban;
                try {
                    const c = K.get(decodeURIComponent(kc[1]));
                    if (!c)
                        return json(res, 404, { error: "no such card" });
                    if (c.status === "running")
                        return json(res, 409, { error: "a worker is on this ticket; stop it before editing" });
                    const list = (v) => (Array.isArray(v) ? v : String(v ?? "").split("\n")).map((x) => String(x).trim()).filter(Boolean).slice(0, 60);
                    const patch = {};
                    if (typeof b.title === "string" && b.title.trim())
                        patch.title = b.title.trim().slice(0, 200);
                    if (typeof b.body === "string")
                        patch.body = b.body.slice(0, 20000);
                    if (b.acceptance !== undefined)
                        patch.acceptance = list(b.acceptance);
                    if (b.test_cases !== undefined)
                        patch.test_cases = list(b.test_cases);
                    if (b.files !== undefined)
                        patch.files = list(b.files);
                    if (b.review_flags !== undefined)
                        patch.review_flags = list(b.review_flags);
                    if (typeof b.test_cmd === "string")
                        patch.test_cmd = b.test_cmd.trim() || undefined;
                    if (typeof b.folder === "string")
                        patch.folder = b.folder.trim() ? K.projects.checkFolder(c.board, b.folder.trim()) : undefined;
                    if (b.depends_on !== undefined)
                        patch.depends_on = list(b.depends_on).map((k) => { const d = K.get(k); if (!d)
                            throw new Error(`no ticket ${k}`); if (d.id === c.id)
                            throw new Error("a ticket cannot depend on itself"); return d.id; });
                    if (b.assignee !== undefined) {
                        const aName = String(b.assignee ?? "").trim();
                        patch.assignee = !aName || aName === "local" || aName === "default" ? undefined : aName;
                    }
                    if (b.status === "backlog" || b.status === "ready") {
                        if (c.type === "epic")
                            return json(res, 400, { error: "an epic's status follows its tickets" });
                        patch.status = b.status;
                    }
                    const n = K.update(c.id, patch, { by: "user", reason: patch.status ? (patch.status === "ready" ? "approved after review" : "moved back to draft") : undefined });
                    if (Object.keys(patch).some((k) => k !== "status"))
                        K.comment(n.id, `Edited in review: ${Object.keys(patch).filter((k) => k !== "status").join(", ")}.`, "user");
                    return json(res, 200, { ok: true, card: n });
                }
                catch (e) {
                    return json(res, 400, { error: errMsg(e) });
                }
            }
            if (kc && req.method === "GET") {
                const d = cardDetail(rt, decodeURIComponent(kc[1]));
                return d ? json(res, 200, d) : json(res, 404, { error: "no such card" });
            }
            if (p === "/api/skills" && req.method === "GET")
                return json(res, 200, { skills: rt.skills.list().map((s) => ({ name: s.name, description: s.description, category: s.category, source: s.source })), dirs: rt.cfg.data.skills.external_dirs ?? [] });
            if (p === "/api/skills/dirs" && req.method === "POST") {
                const b = await body(req);
                const dir = String(b.path ?? "").trim().replace(/^~(?=\/|$)/, homedir());
                const dirs = [...(rt.cfg.data.skills.external_dirs ?? [])].filter((d) => d !== dir);
                if (!b.remove) {
                    if (!dir || !existsSync(dir))
                        return json(res, 400, { error: `folder not found: ${dir || "(empty)"}` });
                    dirs.push(dir);
                }
                rt.cfg.set("skills.external_dirs", dirs);
                rt.skills.invalidate();
                return json(res, 200, { dirs, count: rt.skills.list().length });
            }
            const skm = /^\/api\/skills\/([^/]+)$/.exec(p);
            if (skm && req.method === "GET") {
                const sk = rt.skills.get(decodeURIComponent(skm[1]));
                if (!sk)
                    return json(res, 404, { error: "no such skill" });
                return json(res, 200, { name: sk.name, description: sk.description, category: sk.category, source: sk.source, content: rt.skills.view(sk.name) });
            }
            // ── MCP servers: status, add (saved to config.yaml), reconnect, remove ──
            if (p === "/api/mcp" && req.method === "GET") {
                const servers = rt.cfg.data.mcp_servers ?? {};
                const names = [...new Set([...Object.keys(servers), ...rt.mcp.conns.keys()])];
                return json(res, 200, names.map((name) => {
                    const c = servers[name] ?? {}, conn = rt.mcp.conns.get(name);
                    return {
                        name, enabled: c.enabled !== false, status: conn?.status ?? (c.enabled === false ? "disabled" : "not started"), error: conn?.error,
                        transport: c.url ? "http" : "stdio", target: c.url ?? [c.command, ...(c.args ?? [])].filter(Boolean).join(" "),
                        env: Object.keys(c.env ?? {}), headers: Object.keys(c.headers ?? {}), tools: (conn?.tools ?? []).map((t) => t.name),
                    };
                }));
            }
            if (p === "/api/mcp/presets" && req.method === "GET")
                return json(res, 200, Object.entries(MCP_PRESETS).map(([name, x]) => ({ name, description: x.description, usage: x.usage })));
            if (p === "/api/mcp" && req.method === "POST") {
                const b = await body(req);
                const name = String(b.name ?? b.preset ?? "").trim();
                if (!/^[A-Za-z0-9_-]{1,40}$/.test(name))
                    return json(res, 400, { error: "name: letters, digits, - and _ only" });
                if (b.preset) {
                    let entry;
                    try {
                        entry = presetConfig(String(b.preset), Array.isArray(b.args) ? b.args.map(String) : [], rt.defaultCwd());
                    }
                    catch (e) {
                        return json(res, 400, { error: e.message });
                    }
                    rt.cfg.set(`mcp_servers.${name}`, entry);
                    const conn = await rt.mcp.start(name, entry);
                    return json(res, 200, { name, status: conn.status, error: conn.error, tools: conn.tools.map((t) => t.name) });
                }
                const kv = (x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, String(v)])) : undefined);
                const cfgIn = b.url
                    ? { url: String(b.url), ...(kv(b.headers) ? { headers: kv(b.headers) } : {}) }
                    : { command: String(b.command ?? ""), args: Array.isArray(b.args) ? b.args.map(String) : [], ...(kv(b.env) ? { env: kv(b.env) } : {}) };
                if (!cfgIn.url && !cfgIn.command)
                    return json(res, 400, { error: "give a command (stdio) or a url (HTTP)" });
                rt.cfg.set(`mcp_servers.${name}`, cfgIn);
                const conn = await rt.mcp.start(name, cfgIn);
                return json(res, 200, { name, status: conn.status, error: conn.error, tools: conn.tools.map((t) => t.name) });
            }
            const mm = /^\/api\/mcp\/([^/]+)(\/reconnect)?$/.exec(p);
            if (mm) {
                const name = decodeURIComponent(mm[1]);
                const servers = { ...(rt.cfg.data.mcp_servers ?? {}) };
                if (mm[2] && req.method === "POST") {
                    if (!servers[name])
                        return json(res, 404, { error: "no such server" });
                    const conn = await rt.mcp.start(name, servers[name]);
                    return json(res, 200, { name, status: conn.status, error: conn.error, tools: conn.tools.map((t) => t.name) });
                }
                if (!mm[2] && req.method === "DELETE") {
                    rt.mcp.stop(name);
                    delete servers[name];
                    rt.cfg.set("mcp_servers", servers);
                    return json(res, 200, { ok: true });
                }
            }
            if (p === "/api/memory")
                return json(res, 200, { memory: rt.memory.entries("memory"), user: rt.memory.entries("user") });
            if (p === "/api/bench") {
                const days = Math.max(1, Math.min(365, Number(url.searchParams.get("days")) || 7));
                return json(res, 200, { days, summary: summarize(rt.bench.rows(days)), text: benchText(rt.bench.rows(days), days) });
            }
            if (p === "/api/insights")
                return json(res, 200, { text: insights(rt, Number(url.searchParams.get("days")) || 7) });
            return json(res, 404, { error: "not found" });
        }
        catch (e) {
            log.error(`http ${req.method} ${p}: ${errMsg(e)}`);
            if (!res.headersSent)
                json(res, 500, { error: errMsg(e) });
            else
                res.end();
        }
    });
    await new Promise((resolveP, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolveP());
    });
    const addr = server.address();
    const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host;
    const url = `http://${shownHost.includes(":") ? `[${shownHost}]` : shownHost}:${addr.port}`;
    log.info(`server listening on ${url}`);
    return {
        url, token, webhooks,
        close: () => { if (swarmJob.abort)
            swarmJob.abort.abort(); localLlm.kill(); rt.telemetry.flush(); return new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }); },
    };
}
