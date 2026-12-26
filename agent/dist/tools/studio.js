/** studio: one tool for pages, dashboards, videos and games. Its guide is read only when needed, so it costs little in every chat. */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { showDocument } from "../runtime/documents.js";
import * as S from "../studio/studio.js";
import { resourcePath } from "../util/resources.js";
import { resolvePath } from "../safety/paths.js";
import { enm, int, obj, str } from "./types.js";
const GUIDE = {
    page: `spec: {title, markdown} for a document, or {title, html, css, script} for a designed page. Everything must be inside the page: no links to outside scripts, fonts or pictures.`,
    dashboard: `spec: {title, note, data: "sales.csv" (CSV or JSON file, read again on Refresh) or a list of rows, date: "day column" (adds a time filter), filters: ["region"], refresh: 30 (seconds, optional),
 tiles: [{title: "Sales", value: "sum(amount)", unit: "₹"}], charts: [{title, type: "bar"|"line"|"table", x: "region" or "month(date)", y: "sum(amount)", by: "product" (optional split), unit, wide: true}]}
Values: sum, avg, min, max, count(), distinct over one column. Dates: day, week, month, year. Look at the file's columns first. A title says what the chart shows.`,
    video: `spec: {title, look: "leaf"|"night"|"sunrise"|"paper", size: "wide"|"tall"|"square", voice: true (reads "say" aloud), scenes: [...]}
Scenes: {type:"title",heading,text} {type:"text",heading,text} {type:"bullets",heading,items:[up to 5]} {type:"quote",text,by} {type:"number",value,before,after,text} {type:"chart",heading,data:[["Jan",12]],unit} {type:"image",heading,image:"path.png"}. Each may have seconds and say.
Write the story first: one idea in each scene, few words on screen, the rest in "say". Open with what it is about, end with what to do. Use only real numbers.`,
    game: `spec: {title, help, base: "jump"|"shoot"|"catch"|"match", settings: {...}} or {title, help, controls: ["left","right","action"], script}
A script calls game({ start(){}, update(dt){}, draw(){} }) on a 960 by 540 screen (W, H). In it: key("left") held, pressed("action") just now, pointer {x,y,down,tapped}, rect(x,y,w,h,color,round), circle(x,y,r,color), text(t,x,y,size,color,align), picture(emoji,x,y,size), sky(top,bottom), score(add), sound("jump|point|hit|shoot|win|lose|tap"), spark(x,y), shake(), hit(a,b) for boxes {x,y,w,h}, rand(a,b), win(), lose(). Multiply movement by dt. c is the canvas context.
Keys and touch both work. Start from a base when one is close; ask for its script with action=guide, kind=game, base.`,
};
export const studioTool = {
    name: "studio", toolset: "studio", tier: "full",
    summary: "Make a document or web page (artifact), an interactive dashboard from data, a video, or a playable game; checks it in a browser and shows it.",
    description: "Make and change pages/documents (artifacts), interactive dashboards from a data file, videos and games, checked in a real browser and shown to the user. First action=guide with kind for the spec. update takes only the changed fields. film saves a video as a file; export copies the result into the project.",
    parameters: obj({ action: enm(["guide", "create", "update", "check", "film", "list", "read", "restore", "export"], "what to do"), kind: enm([...S.KINDS], "for guide and create"), id: str("which one"), spec: { type: "object", description: "see guide" }, base: str("guide: show a game base's script"), version: int("restore"), path: str("export: where to") }, ["action"]),
    async handler(a, ctx) {
        const rt = ctx.rt, sid = ctx.session.id, id = String(a.id ?? "");
        const files = (s) => { if (typeof s?.data === "string")
            s.data = resolvePath(ctx.cwd, s.data); for (const c of Array.isArray(s?.scenes) ? s.scenes : [])
            if (c?.image)
                c.image = resolvePath(ctx.cwd, String(c.image)); return s; };
        const report = async (it) => { let bad; try {
            bad = await S.check(rt, it.id);
        }
        catch (e) {
            bad = [`not checked: ${e.message.split("\n")[0]}`];
        } const file = join(S.folder(rt, it.id), "index.html"); await showDocument(rt, sid, file, ctx.session.source === "cli" ? "studio" : ctx.session.source); return `${it.kind} "${it.title}", id ${it.id}, version ${it.version}: ${file}\n${bad.length ? `To fix:\n- ${bad.join("\n- ")}\nCall update with id ${it.id} and the changed fields.` : "Checked in a browser, also at phone size: no problems. It is open for the user."}${it.kind === "video" && !bad.length ? " Call film to save it as a video file." : ""}`; };
        switch (a.action) {
            case "guide": {
                if (a.base) {
                    if (!S.BASES.includes(a.base))
                        return `bases: ${S.BASES.join(", ")}`;
                    return readFileSync(resourcePath("templates", "studio", "games", `${a.base}.js`), "utf8");
                }
                return S.KINDS.includes(a.kind) ? GUIDE[a.kind] : `Say which kind: ${S.KINDS.join(", ")}`;
            }
            case "create": {
                const s = typeof a.spec === "string" ? JSON.parse(a.spec) : a.spec;
                if (!s)
                    return `ERROR: spec is missing.\n${GUIDE[a.kind] ?? ""}`;
                return report(S.save(rt, a.kind, files(s), { session: sid }));
            }
            case "update": {
                const it = S.item(rt, id), s = typeof a.spec === "string" ? JSON.parse(a.spec) : a.spec;
                if (!s)
                    return "ERROR: spec is missing: give the fields to change";
                return report(S.save(rt, it.kind, { ...S.spec(rt, id), ...files(s) }, { id }));
            }
            case "check": return report(S.item(rt, id));
            case "read": return JSON.stringify(S.spec(rt, id), null, 1);
            case "restore": return report(S.restore(rt, id, Number(a.version)));
            case "film": {
                const f = await S.film(rt, id, ctx.progress);
                return `Saved ${f.file} (${Math.round(f.seconds)} seconds). ${f.note}`;
            }
            case "export": {
                const it = S.item(rt, id), dir = S.folder(rt, id), movie = S.movie(rt, id), from = join(dir, it.kind === "video" && movie ? movie : "index.html"), to = resolvePath(ctx.cwd, String(a.path || `${id}${from.slice(from.lastIndexOf("."))}`));
                if (relative(ctx.cwd, to).startsWith("..") || /(^|\/)\.git\//.test(to))
                    return "ERROR: export into the project's folder";
                if (existsSync(to))
                    return `ERROR: ${basename(to)} is already there. Choose another path`;
                mkdirSync(dirname(to), { recursive: true });
                copyFileSync(from, to);
                return `Copied to ${to}`;
            }
            default: return S.items(rt).slice(0, 40).map((i) => `${i.id}: ${i.kind} "${i.title}", version ${i.version}`).join("\n") || "Nothing made yet.";
        }
    },
};
