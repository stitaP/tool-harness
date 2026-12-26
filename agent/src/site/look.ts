/**
 * Design reference → the look the site should have ("make it as creative as <site>").
 *   1. inspect   open the reference in headless Chromium at desktop size, scroll it so lazy parts load, and measure what makes its
 *                look: the colours used most (text, backgrounds, accents), the fonts, the heading scale, how many sections, the
 *                motion (CSS animations, transitions, scroll-linked effects, canvas/video), the media and the layout habits
 *   2. describe  the model turns the measurements into a short mood, traits to carry over and things to avoid
 *   3. apply     the harness picks the brand colour itself (the nearest Tailwind colour to the strongest accent), the stack chooser
 *                gets the look with the spec, and the publish step passes the brand colour to the pack
 * The rule is "inspired by, never copied": no text, logo, image or brand name of the reference goes into the site.
 * Saved as content/look.json.
 */
import { launchChromium } from "../util/launch.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { extractJson, forServer } from "./pipeline.js";

export interface PageStyle {
  url: string; title: string;
  /** most used colours as #rrggbb with how many visible elements use them */
  text: { hex: string; n: number }[]; backgrounds: { hex: string; n: number }[]; accents: { hex: string; n: number }[];
  fonts: { family: string; n: number }[];
  h1: { size: number; weight: number; family: string; letterSpacing: string } | null;
  bodySize: number;
  sections: number; headings: string[];
  motion: { animated: number; transitions: number; keyframes: string[]; scrollLinked: number; canvases: number; videos: number };
  media: { images: number; svgs: number; backgroundImages: number };
  layout: { stickyHeader: boolean; radius: string; maxWidth: number; grids: number; darkPage: boolean; gradients: number; blur: number };
}
export interface DesignLook {
  reference: string; style: PageStyle;
  mood: string; traits: string[]; avoid: string[];
  palette: string[]; brand_color: string; fonts: { heading: string; body: string };
  by: "model" | "harness";
}

/** Runs in the reference page: measurements only, no text beyond the first headings (kept so the model knows the layout). */
export const STYLE_PROBE = `(() => {
  const hex = (c) => { const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?/.exec(c || ""); if (!m || (m[4] !== undefined && Number(m[4]) < 0.2)) return ""; return "#" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join(""); };
  const count = (map, k) => { if (k) map.set(k, (map.get(k) || 0) + 1); };
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, v }));
  const text = new Map(), bg = new Map(), accent = new Map(), fonts = new Map(), radius = new Map(), keyframes = new Set();
  let animated = 0, transitions = 0, scrollLinked = 0, bgImages = 0, gradients = 0, blur = 0, grids = 0;
  const els = [...document.querySelectorAll("body *")].slice(0, 4000);
  for (const el of els) {
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const s = getComputedStyle(el); if (s.visibility === "hidden" || s.display === "none") continue;
    if (el.childNodes && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) { count(text, hex(s.color)); count(fonts, s.fontFamily.split(",")[0].replace(/["']/g, "").trim()); }
    count(bg, hex(s.backgroundColor));
    if (/^(A|BUTTON)$/.test(el.tagName) || el.getAttribute("role") === "button") { count(accent, hex(s.backgroundColor)); count(accent, hex(s.color)); count(accent, hex(s.borderTopColor)); }
    if (s.animationName && s.animationName !== "none") { animated++; s.animationName.split(",").forEach((k) => keyframes.add(k.trim())); }
    if (s.transitionDuration && s.transitionDuration.split(",").some((d) => parseFloat(d) > 0)) transitions++;
    if ((s.animationTimeline && s.animationTimeline !== "auto") || s.viewTimelineName && s.viewTimelineName !== "none") scrollLinked++;
    if (s.backgroundImage && s.backgroundImage !== "none") { if (/gradient/.test(s.backgroundImage)) gradients++; else bgImages++; }
    if (/blur/.test(s.filter + " " + (s.backdropFilter || ""))) blur++;
    if (s.display === "grid") grids++;
    if (s.borderTopLeftRadius && s.borderTopLeftRadius !== "0px") count(radius, s.borderTopLeftRadius);
  }
  const h1 = document.querySelector("h1"); const hs = h1 ? getComputedStyle(h1) : null;
  const header = document.querySelector("header, nav"); const hp = header ? getComputedStyle(header).position : "";
  const bodyBg = hex(getComputedStyle(document.body).backgroundColor) || hex(getComputedStyle(document.documentElement).backgroundColor) || "#ffffff";
  const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const wide = [...document.querySelectorAll("main, section, .container, [class*=container]")].map((e) => e.getBoundingClientRect().width).filter((w) => w > 300);
  return {
    url: location.href, title: document.title.slice(0, 120),
    text: top(text, 6).map((x) => ({ hex: x.k, n: x.v })), backgrounds: top(bg, 6).map((x) => ({ hex: x.k, n: x.v })), accents: top(accent, 6).map((x) => ({ hex: x.k, n: x.v })),
    fonts: top(fonts, 5).map((x) => ({ family: x.k, n: x.v })),
    h1: hs ? { size: parseFloat(hs.fontSize), weight: Number(hs.fontWeight), family: hs.fontFamily.split(",")[0].replace(/["']/g, "").trim(), letterSpacing: hs.letterSpacing } : null,
    bodySize: parseFloat(getComputedStyle(document.body).fontSize),
    sections: document.querySelectorAll("section").length, headings: [...document.querySelectorAll("h1, h2")].slice(0, 12).map((h) => h.textContent.replace(/\\s+/g, " ").trim().slice(0, 80)).filter(Boolean),
    motion: { animated, transitions, keyframes: [...keyframes].slice(0, 12), scrollLinked, canvases: document.querySelectorAll("canvas").length, videos: document.querySelectorAll("video").length },
    media: { images: document.images.length, svgs: document.querySelectorAll("svg").length, backgroundImages: bgImages },
    layout: { stickyHeader: hp === "sticky" || hp === "fixed", radius: (top(radius, 1)[0] || { k: "0px" }).k, maxWidth: Math.round(Math.max(0, ...wide)), grids, darkPage: lum(bodyBg) < 0.4, gradients, blur },
  };
})()`;

/** Open the reference like a visitor (desktop size, scrolled to the end and back so lazy sections and scroll effects start). */
export async function inspectPage(url: string, o: { timeoutMs?: number } = {}): Promise<PageStyle> {
  const { loadPlaywright } = await import("../tools/webtest.js");
  const pw = await loadPlaywright();
  const browser = await launchChromium(pw.chromium, { headless: true });
  try {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await tab.goto(url, { waitUntil: "load", timeout: o.timeoutMs ?? 30_000 });
    for (let y = 0; y < 12; y++) { await tab.mouse.wheel(0, 900); await tab.waitForTimeout(250); }
    await tab.evaluate("window.scrollTo(0, 0)");
    await tab.waitForTimeout(800);
    return await tab.evaluate(STYLE_PROBE) as PageStyle;
  } finally { await browser.close().catch(() => undefined); }
}

// Tailwind's 500 shades: the packs take a colour NAME (primary: 'amber')
const TAILWIND: Record<string, string> = {
  red: "#ef4444", orange: "#f97316", amber: "#f59e0b", yellow: "#eab308", lime: "#84cc16", green: "#22c55e", emerald: "#10b981", teal: "#14b8a6",
  cyan: "#06b6d4", sky: "#0ea5e9", blue: "#3b82f6", indigo: "#6366f1", violet: "#8b5cf6", purple: "#a855f7", fuchsia: "#d946ef", pink: "#ec4899", rose: "#f43f5e",
};
const rgb = (h: string) => { const n = parseInt(h.replace("#", "").slice(0, 6), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const saturation = (h: string) => { const [r, g, b] = rgb(h).map((x) => x / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
/** The Tailwind colour name nearest to a hex colour (by hue-weighted RGB distance). */
export function nearestTailwind(hex: string): string {
  const [r, g, b] = rgb(hex);
  let best = "amber", d = Infinity;
  for (const [name, h] of Object.entries(TAILWIND)) { const [R, G, B] = rgb(h); const x = 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2; if (x < d) { d = x; best = name; } }
  return best;
}
/** The accent the reference leans on: the most used clearly coloured (saturated) colour among buttons/links, then backgrounds. */
export function strongestAccent(s: PageStyle): string | undefined {
  const pick = (xs: { hex: string; n: number }[]) => xs.filter((x) => saturation(x.hex) > 0.35).sort((a, b) => b.n - a.n)[0]?.hex;
  return pick(s.accents) ?? pick(s.backgrounds) ?? pick(s.text);
}

export function styleSummary(s: PageStyle): string {
  const list = (xs: { hex: string; n: number }[]) => xs.map((x) => `${x.hex}×${x.n}`).join(", ") || "-";
  return [
    `reference: ${s.url} ("${s.title}")`,
    `page: ${s.layout.darkPage ? "dark" : "light"} background; text colours ${list(s.text)}; backgrounds ${list(s.backgrounds)}; accents ${list(s.accents)}`,
    `type: fonts ${s.fonts.map((f) => f.family).join(", ") || "-"}; h1 ${s.h1 ? `${s.h1.size}px weight ${s.h1.weight} ${s.h1.family} spacing ${s.h1.letterSpacing}` : "none"}; body ${s.bodySize}px`,
    `structure: ${s.sections} sections; headings: ${s.headings.slice(0, 8).join(" | ") || "-"}`,
    `motion: ${s.motion.animated} animated elements (${s.motion.keyframes.join(", ") || "no named keyframes"}), ${s.motion.transitions} with transitions, ${s.motion.scrollLinked} scroll-linked, ${s.motion.canvases} canvas, ${s.motion.videos} video`,
    `media and layout: ${s.media.images} images, ${s.media.svgs} svg, ${s.media.backgroundImages} background images, ${s.layout.gradients} gradients, ${s.layout.blur} blurred layers, ${s.layout.grids} grids, corner radius ${s.layout.radius}, content width ${s.layout.maxWidth}px, ${s.layout.stickyHeader ? "sticky" : "static"} header`,
  ].join("\n");
}

const LOOK_SCHEMA = {
  type: "object", additionalProperties: false, required: ["mood", "traits", "avoid"],
  properties: {
    mood: { type: "string", minLength: 20, maxLength: 400 },
    traits: { type: "array", minItems: 3, maxItems: 10, items: { type: "string", maxLength: 200 } },
    avoid: { type: "array", maxItems: 6, items: { type: "string", maxLength: 200 } },
  },
};

/** Measure the reference, let the model describe it, pick the brand colour and fonts from the measurements. */
export async function studyLook(url: string, deps: { inspect(url: string): Promise<PageStyle>; chat(req: ChatRequest): Promise<ChatResponse>; progress?(m: string): void }, brief = ""): Promise<DesignLook> {
  deps.progress?.(`opening ${url}`);
  const style = await deps.inspect(url);
  const summary = styleSummary(style);
  deps.progress?.(summary.split("\n").slice(1, 3).join("; "));
  const accent = strongestAccent(style);
  const palette = [...new Set([accent, ...style.backgrounds.map((x) => x.hex), ...style.text.map((x) => x.hex)].filter(Boolean) as string[])].slice(0, 6);
  const fonts = { heading: style.h1?.family || style.fonts[0]?.family || "", body: style.fonts[0]?.family || "" };
  let mood = "", traits: string[] = [], avoid: string[] = [], by: DesignLook["by"] = "harness";
  try {
    const r = await deps.chat({
      messages: [{ role: "system", content: "You are a web designer. From measurements of a reference website, describe its look so another team can build a DIFFERENT site with the same feel. Never copy its words, logo, images or brand." },
        { role: "user", content: `${brief ? `THE NEW SITE: ${brief}\n\n` : ""}MEASUREMENTS:\n${summary}\n\nReply with JSON: mood (2-3 sentences on how it feels), traits (concrete design moves to carry over: layout, type, motion, colour use, imagery), avoid (what would make the new site a copy, or would not suit it).` }] as any,
      json: true, stream: false, temperature: 0.3, maxTokens: 900, thinkingBudget: 256, schema: { name: "design_look", schema: forServer(LOOK_SCHEMA) },
    });
    const j = extractJson(r.content);
    if (typeof j?.mood === "string" && j.mood.length >= 20 && Array.isArray(j.traits) && j.traits.length) { mood = j.mood.trim(); traits = j.traits.map(String).slice(0, 10); avoid = Array.isArray(j.avoid) ? j.avoid.map(String).slice(0, 6) : []; by = "model"; }
  } catch { /* the measurements still stand */ }
  if (!mood) {
    mood = `${style.layout.darkPage ? "Dark" : "Light"} page with ${style.motion.animated + style.motion.transitions > 20 ? "a lot of" : "some"} motion, ${style.sections} sections and a ${style.h1 && style.h1.size >= 56 ? "very large" : "clear"} headline.`;
    traits = [`${style.layout.darkPage ? "dark" : "light"} page`, `headline around ${Math.round(style.h1?.size ?? 48)}px`, `corner radius ${style.layout.radius}`];
  }
  avoid = [...new Set([...avoid, "copying the reference's text, logo, images or name"])];
  return { reference: url, style, mood, traits, avoid, palette, brand_color: accent ? nearestTailwind(accent) : "amber", fonts, by };
}

/** The look as prompt text (stack choice, page writing). */
export function lookText(l: DesignLook): string {
  return [`The owner wants the site to feel like ${l.reference} (inspired by it, never copied).`, `Mood: ${l.mood}`, `Carry over: ${l.traits.join("; ")}`,
    `Avoid: ${l.avoid.join("; ")}`, `Palette: ${l.palette.join(", ")} (brand colour ${l.brand_color}); fonts: ${l.fonts.heading || "-"} / ${l.fonts.body || "-"}.`,
    `Motion in the reference: ${l.style.motion.animated} animated elements, ${l.style.motion.transitions} transitions, ${l.style.motion.scrollLinked} scroll-linked effects.`].join("\n");
}

export function saveLook(contentDir: string, l: DesignLook): void { writeFileSync(join(contentDir, "look.json"), JSON.stringify(l, null, 1)); }
export function loadLook(contentDir: string): DesignLook | undefined {
  const f = join(contentDir, "look.json");
  if (!existsSync(f)) return undefined;
  try { return JSON.parse(readFileSync(f, "utf8")) as DesignLook; } catch { return undefined; }
}
