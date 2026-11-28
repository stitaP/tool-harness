import type { ChatRequest, ChatResponse } from "../providers/types.js";
export interface PageStyle {
    url: string;
    title: string;
    /** most used colours as #rrggbb with how many visible elements use them */
    text: {
        hex: string;
        n: number;
    }[];
    backgrounds: {
        hex: string;
        n: number;
    }[];
    accents: {
        hex: string;
        n: number;
    }[];
    fonts: {
        family: string;
        n: number;
    }[];
    h1: {
        size: number;
        weight: number;
        family: string;
        letterSpacing: string;
    } | null;
    bodySize: number;
    sections: number;
    headings: string[];
    motion: {
        animated: number;
        transitions: number;
        keyframes: string[];
        scrollLinked: number;
        canvases: number;
        videos: number;
    };
    media: {
        images: number;
        svgs: number;
        backgroundImages: number;
    };
    layout: {
        stickyHeader: boolean;
        radius: string;
        maxWidth: number;
        grids: number;
        darkPage: boolean;
        gradients: number;
        blur: number;
    };
}
export interface DesignLook {
    reference: string;
    style: PageStyle;
    mood: string;
    traits: string[];
    avoid: string[];
    palette: string[];
    brand_color: string;
    fonts: {
        heading: string;
        body: string;
    };
    by: "model" | "harness";
}
/** Runs in the reference page: measurements only, no text beyond the first headings (kept so the model knows the layout). */
export declare const STYLE_PROBE = "(() => {\n  const hex = (c) => { const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?/.exec(c || \"\"); if (!m || (m[4] !== undefined && Number(m[4]) < 0.2)) return \"\"; return \"#\" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, \"0\")).join(\"\"); };\n  const count = (map, k) => { if (k) map.set(k, (map.get(k) || 0) + 1); };\n  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, v }));\n  const text = new Map(), bg = new Map(), accent = new Map(), fonts = new Map(), radius = new Map(), keyframes = new Set();\n  let animated = 0, transitions = 0, scrollLinked = 0, bgImages = 0, gradients = 0, blur = 0, grids = 0;\n  const els = [...document.querySelectorAll(\"body *\")].slice(0, 4000);\n  for (const el of els) {\n    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;\n    const s = getComputedStyle(el); if (s.visibility === \"hidden\" || s.display === \"none\") continue;\n    if (el.childNodes && [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) { count(text, hex(s.color)); count(fonts, s.fontFamily.split(\",\")[0].replace(/[\"']/g, \"\").trim()); }\n    count(bg, hex(s.backgroundColor));\n    if (/^(A|BUTTON)$/.test(el.tagName) || el.getAttribute(\"role\") === \"button\") { count(accent, hex(s.backgroundColor)); count(accent, hex(s.color)); count(accent, hex(s.borderTopColor)); }\n    if (s.animationName && s.animationName !== \"none\") { animated++; s.animationName.split(\",\").forEach((k) => keyframes.add(k.trim())); }\n    if (s.transitionDuration && s.transitionDuration.split(\",\").some((d) => parseFloat(d) > 0)) transitions++;\n    if ((s.animationTimeline && s.animationTimeline !== \"auto\") || s.viewTimelineName && s.viewTimelineName !== \"none\") scrollLinked++;\n    if (s.backgroundImage && s.backgroundImage !== \"none\") { if (/gradient/.test(s.backgroundImage)) gradients++; else bgImages++; }\n    if (/blur/.test(s.filter + \" \" + (s.backdropFilter || \"\"))) blur++;\n    if (s.display === \"grid\") grids++;\n    if (s.borderTopLeftRadius && s.borderTopLeftRadius !== \"0px\") count(radius, s.borderTopLeftRadius);\n  }\n  const h1 = document.querySelector(\"h1\"); const hs = h1 ? getComputedStyle(h1) : null;\n  const header = document.querySelector(\"header, nav\"); const hp = header ? getComputedStyle(header).position : \"\";\n  const bodyBg = hex(getComputedStyle(document.body).backgroundColor) || hex(getComputedStyle(document.documentElement).backgroundColor) || \"#ffffff\";\n  const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };\n  const wide = [...document.querySelectorAll(\"main, section, .container, [class*=container]\")].map((e) => e.getBoundingClientRect().width).filter((w) => w > 300);\n  return {\n    url: location.href, title: document.title.slice(0, 120),\n    text: top(text, 6).map((x) => ({ hex: x.k, n: x.v })), backgrounds: top(bg, 6).map((x) => ({ hex: x.k, n: x.v })), accents: top(accent, 6).map((x) => ({ hex: x.k, n: x.v })),\n    fonts: top(fonts, 5).map((x) => ({ family: x.k, n: x.v })),\n    h1: hs ? { size: parseFloat(hs.fontSize), weight: Number(hs.fontWeight), family: hs.fontFamily.split(\",\")[0].replace(/[\"']/g, \"\").trim(), letterSpacing: hs.letterSpacing } : null,\n    bodySize: parseFloat(getComputedStyle(document.body).fontSize),\n    sections: document.querySelectorAll(\"section\").length, headings: [...document.querySelectorAll(\"h1, h2\")].slice(0, 12).map((h) => h.textContent.replace(/\\s+/g, \" \").trim().slice(0, 80)).filter(Boolean),\n    motion: { animated, transitions, keyframes: [...keyframes].slice(0, 12), scrollLinked, canvases: document.querySelectorAll(\"canvas\").length, videos: document.querySelectorAll(\"video\").length },\n    media: { images: document.images.length, svgs: document.querySelectorAll(\"svg\").length, backgroundImages: bgImages },\n    layout: { stickyHeader: hp === \"sticky\" || hp === \"fixed\", radius: (top(radius, 1)[0] || { k: \"0px\" }).k, maxWidth: Math.round(Math.max(0, ...wide)), grids, darkPage: lum(bodyBg) < 0.4, gradients, blur },\n  };\n})()";
/** Open the reference like a visitor (desktop size, scrolled to the end and back so lazy sections and scroll effects start). */
export declare function inspectPage(url: string, o?: {
    timeoutMs?: number;
}): Promise<PageStyle>;
/** The Tailwind colour name nearest to a hex colour (by hue-weighted RGB distance). */
export declare function nearestTailwind(hex: string): string;
/** The accent the reference leans on: the most used clearly coloured (saturated) colour among buttons/links, then backgrounds. */
export declare function strongestAccent(s: PageStyle): string | undefined;
export declare function styleSummary(s: PageStyle): string;
/** Measure the reference, let the model describe it, pick the brand colour and fonts from the measurements. */
export declare function studyLook(url: string, deps: {
    inspect(url: string): Promise<PageStyle>;
    chat(req: ChatRequest): Promise<ChatResponse>;
    progress?(m: string): void;
}, brief?: string): Promise<DesignLook>;
/** The look as prompt text (stack choice, page writing). */
export declare function lookText(l: DesignLook): string;
export declare function saveLook(contentDir: string, l: DesignLook): void;
export declare function loadLook(contentDir: string): DesignLook | undefined;
