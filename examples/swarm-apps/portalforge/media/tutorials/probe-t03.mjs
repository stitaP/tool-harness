// US0353 diagnostic probe: reproduce the tutorial's steps with logging to find
// why `.portal-catalog-card:has-text("Orders API") a.portal-catalog-open` never
// becomes visible. Run: node media/tutorials/probe-t03.mjs
import { createRequire } from "node:module";
import { join } from "node:path";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

const require = createRequire(join(process.env.HARNESS_AGENT_DIR ?? join(process.env.HOME, "Documents/GitHub/tool-harness/agent"), "package.json"));
const { chromium } = require("playwright-core");

const base = await startDemoServer();
console.log("BASE =", base);

// 1. Raw API check with a cookie session (what the page's fetch would get).
const login = await fetch(`${base}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "demo@example.com", password: "demo123456" }),
});
const setCookie = login.headers.get("set-cookie") ?? "";
const cookie = setCookie.split(";")[0];
console.log("login:", login.status, "cookie:", cookie ? cookie.slice(0, 30) + "…" : "NONE");

const cat = await fetch(`${base}/api/portal/catalogs`, { headers: { cookie } });
console.log("GET /api/portal/catalogs:", cat.status, (await cat.text()).slice(0, 400));

// 2. Browser click-through, exactly like the tutorial.
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => console.log("[console]", m.type(), m.text().slice(0, 200)));
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
page.on("requestfailed", (r) => console.log("[reqfail]", r.url(), r.failure()?.errorText));

await page.goto(`${base}/`, { waitUntil: "load" });
await page.locator(".tool-grid").waitFor({ state: "visible", timeout: 20000 });

const toolCards = await page.$$eval(".tool-card h2", (els) => els.map((e) => e.textContent.trim()));
console.log("tool cards:", JSON.stringify(toolCards));

const portalCard = page.locator('.tool-card:has(h2:text-is("Portal"))');
console.log("portal tool-card count:", await portalCard.count());

await demoSignIn(page, "owner");
console.log("signed in, url:", page.url());

// Click the Portal tool card like the tutorial does.
await page.click('.tool-card:has(h2:text-is("Portal"))');
await page.waitForLoadState("load").catch(() => {});
await page.waitForTimeout(2500);
console.log("after click url:", page.url());

const rootHtml = await page.evaluate(() => {
  const r = document.getElementById("portal-root");
  return r ? r.innerHTML.slice(0, 600) : "NO #portal-root";
});
console.log("#portal-root:", rootHtml);

const listCount = await page.locator(".portal-catalog-list").count();
const cardCount = await page.locator(".portal-catalog-card").count();
const ordersOpen = await page.locator('.portal-catalog-card:has-text("Orders API") a.portal-catalog-open').count();
console.log("list:", listCount, "cards:", cardCount, "orders-open-link:", ordersOpen);

// 3. Direct page loads (reference + try-it) to check they render too.
await page.goto(`${base}/portal/reference.html?catalog=demo-api-orders&version=1`, { waitUntil: "load" });
await page.waitForTimeout(2000);
const refHtml = await page.evaluate(() => {
  const r = document.querySelector(".reference-root, #reference-root");
  return r ? r.innerHTML.slice(0, 400) : "NO reference root";
});
console.log("reference root:", refHtml);

await page.goto(`${base}/portal/try-it.html?catalog=demo-api-orders&version=1`, { waitUntil: "load" });
await page.waitForTimeout(2000);
const tryHtml = await page.evaluate(() => {
  const r = document.querySelector(".tryit-root, #tryit-root");
  return r ? r.innerHTML.slice(0, 400) : "NO tryit root";
});
console.log("tryit root:", tryHtml);

await browser.close();
console.log("PROBE DONE");
