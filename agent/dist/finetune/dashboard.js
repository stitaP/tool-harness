/** Standalone fine-tuning dashboard: reads a run directory (state.json, events.jsonl, rounds/rN/eval.json, lessons.json). Read-only. */
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { uiPage } from "../server/ui.js";
const here = fileURLToPath(new URL(".", import.meta.url));
export function startFinetuneDashboard(runDir, port = 7450, host = "127.0.0.1") {
    const dir = resolve(runDir);
    const html = () => uiPage(join(here, "../../ui/finetune.html"));
    const json = (p, fallback = null) => { try {
        return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback;
    }
    catch {
        return fallback;
    } };
    const server = createServer((req, res) => {
        const u = new URL(req.url ?? "/", "http://x");
        const send = (code, body, type = "application/json") => { res.writeHead(code, { "content-type": type + "; charset=utf-8", "cache-control": "no-store" }); res.end(body); };
        try {
            if (u.pathname === "/")
                return send(200, html(), "text/html");
            if (u.pathname === "/api/state")
                return send(200, JSON.stringify(json(join(dir, "state.json"), { rounds: [] })));
            if (u.pathname === "/api/speed")
                return send(200, JSON.stringify(json(join(dir, "speed.json"))));
            if (u.pathname === "/api/lessons")
                return send(200, JSON.stringify(json(join(dir, "lessons.json"))));
            if (u.pathname === "/api/events") {
                const n = Math.min(300, Number(u.searchParams.get("n")) || 40);
                const p = join(dir, "events.jsonl");
                const lines = existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).slice(-n).map((l) => { try {
                    return JSON.parse(l);
                }
                catch {
                    return null;
                } }).filter(Boolean).filter((e) => e.type !== "server") : [];
                return send(200, JSON.stringify(lines));
            }
            const m = u.pathname.match(/^\/api\/eval\/(\d+)$/);
            if (m)
                return send(200, JSON.stringify(json(Number(m[1]) === 0 ? join(dir, "baseline_eval.json") : join(dir, "rounds", `r${m[1]}`, "eval.json"), {})));
            send(404, "{}");
        }
        catch (e) {
            send(500, JSON.stringify({ error: String(e?.message ?? e) }));
        }
    });
    return new Promise((ok, fail) => { server.on("error", fail); server.listen(port, host, () => ok({ url: `http://${host}:${port}/`, close: () => server.close() })); });
}
