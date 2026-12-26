/** Home page: the sample job that grows the tree, the swarm, and the stem beside the features. */
import { board } from "./board.js";
import { builder } from "./build.js";
import { tools } from "./tools.js";
import { share } from "./share.js";
import { FRUIT_COLORS, still } from "./life.js";
const $ = (s) => document.querySelector(s);
const tree = window.StitapTree($("#tree"), { seed: 7, season: 8000 }), stage = $("#demo"), slider = $("#growth"), list = $("#steps"), site = builder($("#site"));
const parts = document.querySelectorAll(".parts li");   // each part of the tree is named as a part of a program while it grows
const JOBS = {
  shop: ["Plan the shop. You approve the plan", "Build the product pages and the cart", "Test: the Pay button does nothing. Sent back", "Fix the button and test again", "Check that everything built earlier still works", "Save the work. The shop is done"],
  form: ["Plan the form. You approve the plan", "Build the form and its thank-you page", "Test: the message never arrives. Sent back", "Fix the sending and test again", "Check that the rest of the site still works", "Save the work. The form is done"],
  report: ["Plan the report. You approve the plan", "Read the sales files and draw the charts", "Test: March is missing. Sent back", "Add March and check the totals again", "Check that the other reports still match", "Save the work. The report is done"],
};
const AT = [0.2, 0.42, 0.52, 0.72, 0.88, 1], FAIL = 2; let timer = 0, step = -1, year = 0;   // when the job is done, the tree goes on through the seasons
function show(g) {
  stage.style.setProperty("--g", g); for (const l of parts) l.classList.toggle("in", g >= +l.dataset.from); slider.value = Math.round(g * 100); const now = AT.findIndex((a) => g < a - 0.004), n = now < 0 ? AT.length : now;
  site.stage(n); [...list.children].forEach((li, i) => { li.className = i < n ? (i === FAIL && n === FAIL + 1 ? "no" : "ok") : i === n && g > 0 ? "now" : ""; });
  slider.setAttribute("aria-valuetext", n === AT.length ? "Full tree: the job is done" : `${Math.round(g * 100)} percent grown. ${n ? "Finished: " + list.children[n - 1].textContent : "A seed"}`); if (g >= 1) { if (still()) tree.bloom(true); else clearTimeout(year), year = setTimeout(() => tree.year(true), 1700); } else { clearTimeout(year); tree.year(false).bloom(false); }
}
function next() { step++; if (step >= AT.length) return; tree.grow(AT[step], 1500); show(AT[step]); if (step === FAIL) setTimeout(() => { tree.gust(1.2).shed(26); }, 500); timer = setTimeout(next, step === FAIL ? 3400 : 2600); }
function play(job) {
  clearTimeout(timer); list.replaceChildren(...JOBS[job].map((t) => Object.assign(document.createElement("li"), { textContent: t }))); document.querySelectorAll("#pick button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.job === job));
  site.open(job); if (still()) { tree.grow(1, 0); return show(1); } step = -1; tree.grow(0, 0); show(0); timer = setTimeout(next, 700);
}
let job = "shop"; $("#pick").onclick = (e) => { const b = e.target.closest("button"); if (b) play(job = b.dataset.job); }; $("#again").onclick = () => play(job);
slider.oninput = () => { clearTimeout(timer); const g = slider.value / 100; tree.grow(g, 260); show(g); };
play(job); document.addEventListener("stillness", () => { if (still()) { clearTimeout(timer); clearTimeout(year); tree.year(false).grow(1, 0); show(1); } });

document.documentElement.classList.add("js"); board($("#plan")); tools($("#tools")); share($("#share"));
const ways = $(".ways"), io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -22% 0px" });
for (const w of ways.children) io.observe(w);
if (!still()) { let due = false; const stem = () => { due = false; const r = ways.getBoundingClientRect(); ways.style.setProperty("--v", Math.min(1, Math.max(0, (innerHeight * 0.78 - r.top) / r.height)).toFixed(3)); }; addEventListener("scroll", () => { if (!due) { due = true; requestAnimationFrame(stem); } }, { passive: true }); stem(); }

/* the swarm: a trunk and its model light up together */
{ const c = document.querySelector(".swarm canvas"), crew = [...document.querySelectorAll(".crew li")]; let held = false, on = -1, turn = 0; const lit = (i) => { on = i; c.dataset.on = i; crew.forEach((e, n) => e.classList.toggle("on", n === i)); };
  c.addEventListener("swarm", (e) => { const i = e.detail.on; if (i !== on) lit(i); }); crew.forEach((e, i) => { e.onpointerenter = () => { held = true; lit(i); }; e.onpointerleave = () => { held = false; lit(-1); }; });
  c.addEventListener("pointerenter", () => { held = true; }); c.addEventListener("pointerleave", () => { held = false; lit(-1); });
  new IntersectionObserver((e) => { clearInterval(turn); if (e[e.length - 1].isIntersecting) turn = setInterval(() => { if (!held && !still()) lit(on >= crew.length - 1 ? -1 : on + 1); }, 2400); }, { threshold: 0.4 }).observe(c); }

/* the branch with six fruits: a fruit and its list light up together, one after another until someone points at one */
{ const c = document.querySelector(".orchard canvas"), kinds = [...document.querySelectorAll(".kinds>div")]; let turn = 0, held = false, on = -1; const lit = (i) => { on = i; c.dataset.on = i; kinds.forEach((k, n) => k.classList.toggle("on", n === i)); };
  kinds.forEach((k, i) => { k.style.setProperty("--hue", FRUIT_COLORS[i]); k.onpointerenter = () => { held = true; lit(i); }; k.onpointerleave = () => { held = false; }; }); c.addEventListener("fruit", (e) => { held = e.detail >= 0; if (held) lit(e.detail); });
  new IntersectionObserver((e) => { clearInterval(turn); if (e[e.length - 1].isIntersecting) turn = setInterval(() => { if (!held && !still()) lit((on + 1) % kinds.length); }, 2600); }, { threshold: 0.4 }).observe(c); document.addEventListener("stillness", () => { if (still()) lit(-1); }); }

/* the year of a project: the sky, the names on the tree and the step below it follow the season. Click a season to go there */
{ const steps = [...document.querySelectorAll(".year button")], told = [...document.querySelectorAll(".told p")], names = JSON.parse($("#seasons").textContent), usual = [...parts].map((l) => [l.children[0].textContent, l.children[1].textContent]); let was = -2, swap = 0;
  const name = (s) => [...parts].forEach((l, i) => { const [b, t] = s < 0 ? usual[i] : names[s][l.classList[0]]; l.children[0].textContent = b; l.children[1].textContent = t; });
  const follow = () => { const s = Math.floor(tree.season); if (s === was) return; const first = was === -2; was = s; steps.forEach((e, i) => e.setAttribute("aria-pressed", i === s)); told.forEach((e, i) => e.classList.toggle("on", i === Math.max(0, s))); if (s < 0) delete stage.dataset.season; else stage.dataset.season = s;
    clearTimeout(swap); if (first || still()) return name(s); stage.classList.add("turning"); swap = setTimeout(() => { name(s); stage.classList.remove("turning"); }, 320); };
  steps.forEach((e, i) => { e.onclick = () => { clearTimeout(timer); clearTimeout(year); step = AT.length; if (tree.p < 1) { tree.grow(1, 900); show(1); clearTimeout(year); } tree.bloom(false).go(i); follow(); }; });
  setInterval(() => { if (!document.hidden) follow(); }, 200); follow(); }
