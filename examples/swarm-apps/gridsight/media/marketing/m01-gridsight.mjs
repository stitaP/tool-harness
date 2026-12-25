// GridSight marketing video: what it is for, then the real app doing it (genuine clicks and typing in a demo copy).
// node media/marketing/run.mjs m01            → media/marketing/out/m01-gridsight.mp4 (1920x1080)
// VERTICAL=1 node media/marketing/run.mjs m01 → media/marketing/out/vertical/m01-gridsight-vertical.mp4 (1080x1920, phone layout)
import { VERTICAL } from "./lib.mjs";
import { BASE, demoSignIn } from "./common.mjs";

const PHONE = VERTICAL;
const nav = (view) => PHONE ? `#mobile-tabbar [data-tab="${view}"]` : `.app-left-rail [data-view="${view}"]`;
const cell = (row, col) => `.cell[data-row="${row}"][data-col="${col}"]`;
const LAST = PHONE ? 13 : 25;            // the phone shows the first year; the laptop both years
const YEAR = PHONE ? "2025" : "two years";

// GridSight's own colours on the title cards (the recorder's default cards are warm cream)
const STYLE = `<style>
#tut-title{background:radial-gradient(1100px 700px at 100% 0%,#dbe7ff 0,transparent 60%),radial-gradient(900px 600px at 0% 100%,#e0f2f1 0,transparent 55%),#f8fafc!important;color:#0f172a!important}
#tut-title .brand{color:#2563eb!important;letter-spacing:.02em}#tut-title .k{color:#0f766e!important}
#tut-title p{color:#475569!important}#tut-title li{border-color:#cbd5e1!important;color:#0f172a}
#tut-title .cta{margin-top:30px;display:inline-block;background:#2563eb;color:#fff;font:700 24px Inter,system-ui;padding:14px 28px;border-radius:14px;align-self:flex-start}
html.tut-v.tut-phone #tut-title .cta{font-size:16px;padding:10px 18px;margin-top:20px}
</style>`;
const card = ({ k, h1, p, items = [], cta = "" }) => `${STYLE}<div class="brand">GridSight</div><div class="k">${k}</div><h1>${h1}</h1><p>${p}</p>${items.length ? `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}${cta ? `<div class="cta">${cta}</div>` : ""}`;

/** Drag across the grid from one cell to another, with the cursor following. */
async function drag(h, from, to) {
  const page = h.page;
  await h.point(from, { ring: false, ms: 600 });
  const a = await page.locator(from).boundingBox(), b = await page.locator(to).boundingBox();
  await page.mouse.move(a.x + 10, a.y + a.height / 2); await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    const x = a.x + 10 + (b.x - a.x) * i / 24, y = a.y + a.height / 2 + (b.y - a.y) * i / 24;
    await page.mouse.move(x, y); await page.evaluate(([x, y]) => window.__tut?.move(x, y), [x, y]); await h.wait(30);
  }
  await page.mouse.up(); await h.wait(500);
}

/** Type into a cell the way a person does: double-click it, type, press Enter. */
async function typeCell(h, row, col, text) {
  await h.point(cell(row, col), { ms: 500 });
  await h.page.locator(cell(row, col)).dblclick(); await h.wait(200);
  await h.page.keyboard.type(text, { delay: 55 }); await h.wait(250);
  await h.page.keyboard.press("Enter"); await h.wait(500);
  await h.unring();
}

/** Click the node on the insight map that points at the outlier's cells. */
async function clickOutlierNode(h) {
  const page = h.page;
  const t = await page.evaluate(() => {
    const panel = window.gridSightAnalyze, map = panel.fractalMap;
    const nodes = (panel.currentLayoutNodes || []).filter((n) => n.insightRef?.type === "cells");
    const node = nodes.find((n) => /outlier/i.test(n.type ?? n.kind ?? n.label ?? "")) ?? nodes.at(-1);
    if (!node) return null;
    const r = map.canvas.getBoundingClientRect(), tr = map.getTransform();
    return { x: r.left + node.x * tr.scale + tr.translateX, y: r.top + node.y * tr.scale + tr.translateY };
  });
  if (!t) throw new Error("no insight node points at cells");
  await page.evaluate(([x, y]) => { window.__tut?.move(x, y); window.__tut?.ring({ x: x - 22, y: y - 22, w: 44, h: 44 }); }, [t.x, t.y]); await h.wait(900);
  await page.evaluate(([x, y]) => window.__tut?.ripple(x, y), [t.x, t.y]);
  await page.mouse.click(t.x, t.y); await h.wait(700); await h.unring();
  await page.waitForFunction(() => document.querySelectorAll(".cell.selected").length > 0, null, { timeout: 10000 });
}

async function addTile(h, kind, range, chart) {
  await h.click("#add-tile");
  await h.click(`#tile-kind-picker [data-kind="${kind}"]`, { after: 300 });
  if (chart) await h.click(`#chart-gallery [data-chart-type="${chart}"]`, { after: 300 });
  await h.type("#tile-range", range, { clear: true, delay: 35 });
  await h.click("#confirm-add-tile", { after: 1000 });
}

export default {
  id: "m01-gridsight",
  url: `${BASE}/`,
  phone: true,
  setup: async (page) => { await demoSignIn(page); },
  steps: [
    { say: "Meet GridSight. The spreadsheet that doesn't just hold your numbers. It explains them.",
      do: (h) => h.title(card({ k: "Spreadsheets · Dashboards · Machine learning", h1: "Your spreadsheet just hired a data analyst.", p: "Formulas, live dashboards and built-in machine learning, in one app that runs in your browser.", items: ["60+ formulas", "15 chart types", "Automatic insights", "Forecasts", "Works offline"] })), pad: 1.2 },
    { say: "Most teams copy their numbers into three different tools, just to chart them, analyse them, and forecast them. GridSight does all of it, right next to your data.",
      do: (h) => h.title(card({ k: "Why GridSight", h1: "Spreadsheets hold numbers. Not answers.", p: "Charts in one tool, analysis in another, forecasts in a third. GridSight puts them all beside your data, so anyone on the team can find the answer." })), pad: 1 },
    { do: (h) => h.title(null) },

    // 1. A real spreadsheet
    { say: `Here are ${YEAR} of sales for a small online store. Revenue, ad spend, orders and visitors, month by month.`, cap: "Your data, in a familiar grid",
      do: async (h) => { await h.point(cell(0, 1), { ms: 800 }); await h.point(cell(LAST - 1, 1), { ms: 800 }); await h.unring(); } },
    { say: "It's a real spreadsheet. Type a formula, and the total appears at once. More than sixty functions are built in.", cap: "Type <b>=SUM(B2:B" + LAST + ")</b>",
      do: async (h) => { await typeCell(h, LAST + 1, 0, "Total"); await typeCell(h, LAST + 1, 1, `=SUM(B2:B${LAST})`); } },
    { say: "Format it the way you like.", cap: "Number format <b>#,##0</b>",
      do: async (h) => { await h.click(cell(LAST + 1, 1), { after: 300 }); await h.select('[data-action="number-format"]', "#,##0"); } },

    // 2. Dashboards
    { say: "Select the months and the revenue.", cap: "Select <b>A1:B" + LAST + "</b>",
      do: (h) => drag(h, cell(0, 0), cell(LAST - 1, 1)) },
    { say: "Press Insert chart. GridSight opens the dashboard with your selection ready.", cap: "<b>Insert chart</b>",
      do: (h) => h.click('[data-action="insert-chart"]', { after: 900 }) },
    { say: "Pick a line chart, and your revenue trend is on the dashboard.", cap: "Choose <b>line</b>, then <b>Add to dashboard</b>",
      do: async (h) => { await h.click('#chart-gallery [data-chart-type="line"]', { after: 400 }); await h.click("#confirm-add-tile", { after: 1200 }); } },
    { say: "Add a KPI tile for total revenue.", cap: "<b>Add tile</b> → <b>KPI</b>",
      do: (h) => addTile(h, "kpi", `Sheet1!B2:B${LAST}`) },
    { say: "There are fifteen chart types, including 3D charts.", cap: "<b>Add tile</b> → <b>3D column</b>",
      do: async (h) => { await addTile(h, "chart", "Sheet1!A1:B7", "3D column"); await h.scroll("#dashboard-stage", 500); } },
    { say: "And dashboards stay live. Change a number in the sheet, and every chart updates on its own.", cap: "Change a cell → the dashboard follows",
      do: async (h) => {
        await h.click(nav("sheets"), { after: 600 });
        await typeCell(h, LAST - 1, 1, "12500");
        await h.click(nav("dashboard"), { after: 800 });
        await h.scroll("#dashboard-stage", -800);
        await h.point(".dashboard-tile >> nth=0", { ms: 1200 }); await h.unring();
      }, pad: 1 },

    // 3. Built-in machine learning
    { say: "Now the best part. Open Analyze, and press Run. GridSight's built-in machine learning reads the whole table, and finds what matters.", cap: "<b>Analyze</b> → <b>Run</b>",
      do: async (h) => {
        await h.click(nav("analyze"), { after: 700 });
        await h.type("#range-input", `A1:E${LAST}`, { clear: true, delay: 40 });
        await h.click("#generate-btn", { after: 300 });
        await h.page.waitForFunction(() => document.querySelectorAll(".insight-card").length >= 3, null, { timeout: 30000 });
      } },
    { say: "It spots correlations, trends, outliers, clusters and seasonality, and writes each one as a plain sentence anyone can read.", cap: "Insights in plain words",
      do: async (h) => { await h.point(".insight-card >> nth=0", { ms: 1500 }); await h.point(".insight-card >> nth=1", { ms: 1500 }); await h.unring(); } },
    { say: "Every insight is on a map. Click one, and GridSight shows you the exact cells behind it.", cap: "Click the map → see the cells",
      do: async (h) => { await h.scroll("#fractal-container", 0).catch(() => {}); await clickOutlierNode(h); await h.click(nav("sheets"), { after: 900 }).catch(() => {}); } },
    { say: "Need a forecast? Type M L dot FORECAST, like any other formula. GridSight learns the seasonal pattern, and predicts next month's revenue.", cap: "Type <b>=ML.FORECAST(B2:B" + LAST + ",1,12)</b>",
      do: async (h) => {
        await h.click(nav("sheets"), { after: 500 }).catch(() => {});
        await typeCell(h, LAST + 2, 0, "Next month");
        await typeCell(h, LAST + 2, 1, `=ML.FORECAST(B2:B${LAST},1,12)`);
        await h.wait(1200);
        await h.click(cell(LAST + 2, 1), { after: 300 }); await h.select('[data-action="number-format"]', "#,##0");
        await h.point(cell(LAST + 2, 1), { ms: 1200 }); await h.unring();
      }, pad: 1 },

    // Close
    { say: "GridSight. Spreadsheets, dashboards and machine learning, in one place. It runs in your browser, installs on your phone, works offline, and keeps your data on your own server. Try GridSight today.",
      do: (h) => h.title(card({ k: "One app for the whole question", h1: "GridSight. Spreadsheets that explain themselves.", p: "Runs in any browser, installs on your phone, works offline, and keeps your data on your own server.", items: ["Formulas & formats", "Live dashboards", "3D charts", "Automatic insights", "ML forecasts"], cta: "Try GridSight today" })), pad: 2.5 },
  ],
};
