import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const L = () => import("../dist/site/look.js");
const style = (o = {}) => ({
  url: "https://ref.example/", title: "Ref",
  text: [{ hex: "#111111", n: 300 }, { hex: "#6b7280", n: 80 }], backgrounds: [{ hex: "#fffaf0", n: 40 }, { hex: "#f97316", n: 12 }],
  accents: [{ hex: "#ffffff", n: 30 }, { hex: "#ea580c", n: 18 }], fonts: [{ family: "Inter", n: 250 }],
  h1: { size: 72, weight: 800, family: "Fraunces", letterSpacing: "-2px" }, bodySize: 17, sections: 9, headings: ["Hello"],
  motion: { animated: 14, transitions: 60, keyframes: ["float", "marquee"], scrollLinked: 3, canvases: 1, videos: 0 },
  media: { images: 20, svgs: 30, backgroundImages: 4 }, layout: { stickyHeader: true, radius: "24px", maxWidth: 1200, grids: 6, darkPage: false, gradients: 5, blur: 2 }, ...o,
});

test("look: brand colour is the nearest Tailwind colour to the strongest accent; the model's mood is kept; never copy is always in avoid", async () => {
  const { studyLook, nearestTailwind, strongestAccent, lookText, saveLook, loadLook } = await L();
  assert.equal(nearestTailwind("#ea580c"), "orange");
  assert.equal(nearestTailwind("#16a34a"), "green");
  assert.equal(strongestAccent(style()), "#ea580c");   // white buttons text is not an accent; the orange is
  const asked = [];
  const chat = async (req) => { asked.push(req.messages[1].content); return { content: JSON.stringify({ mood: "Warm, playful and bold, with big serif headlines and floating shapes.", traits: ["oversized serif headline", "floating motion", "rounded 24px cards"], avoid: ["a dark page"] }) }; };
  const l = await studyLook("https://ref.example/", { inspect: async () => style(), chat }, "a cookie brand");
  assert.equal(l.by, "model");
  assert.equal(l.brand_color, "orange");
  assert.equal(l.fonts.heading, "Fraunces");
  assert.ok(l.avoid.some((x) => /copying the reference/.test(x)));
  assert.match(asked[0], /THE NEW SITE: a cookie brand[\s\S]*72px weight 800 Fraunces[\s\S]*14 animated elements \(float, marquee\)/);
  assert.match(lookText(l), /inspired by it, never copied[\s\S]*brand colour orange/);
  const dir = mkdtempSync(join(tmpdir(), "look-"));
  saveLook(dir, l);
  assert.equal(loadLook(dir).brand_color, "orange");
});

test("look: without a usable model reply the measurements still give a look", async () => {
  const { studyLook } = await L();
  const l = await studyLook("https://ref.example/", { inspect: async () => style({ accents: [], backgrounds: [{ hex: "#ffffff", n: 9 }], text: [{ hex: "#2563eb", n: 5 }] }), chat: async () => ({ content: "no json" }) });
  assert.equal(l.by, "harness");
  assert.equal(l.brand_color, "blue");
  assert.match(l.mood, /Light page with a lot of motion/);
});

test("look: the stack choice is told the look", async () => {
  const { chooseStack } = await import("../dist/site/stack.js");
  let prompt = "";
  const chat = async (req) => { prompt = req.messages[1].content; return { content: JSON.stringify({ frontend: "nope", cms: "nope", reason: "x" }) }; };
  await chooseStack({ spec: "# Cookies\n\n## Pages\n- index.html: Home", look: "The owner wants the site to feel like https://ref.example/" }, { chat }).catch(() => undefined);
  assert.match(prompt, /THE LOOK THE OWNER WANTS[\s\S]*ref\.example/);
});
