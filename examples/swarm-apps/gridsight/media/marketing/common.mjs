// Demo copy of GridSight for the marketing video: its own server on a free port with its own database
// (media/marketing/demo-data), a fresh demo account per run, and two years of made-up store sales in the grid.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { salesTable } from "./data.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DATA = fileURLToPath(new URL("./demo-data/", import.meta.url));
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });

let base = process.env.DEMO_BASE;
if (!base) {
  rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true });
  const port = await freePort();
  const child = spawn(process.execPath, ["server.mjs", `--port=${port}`], { cwd: ROOT, env: { ...process.env, GRIDSIGHT_DB_PATH: DATA + "demo.db" }, stdio: "ignore" });
  process.on("exit", () => child.kill());
  base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
}
export const BASE = base;

/** Sign in a new demo account through the app's own API (no password on screen) and fill the grid with the sales data. */
export async function demoSignIn(page) {
  const email = `demo-${Date.now()}@gridsight.test`, password = randomBytes(12).toString("hex") + "A1!";
  const status = await page.evaluate(async ([email, password]) => (await fetch("/api/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) })).status, [email, password]);
  if (status !== 201) throw new Error(`demo sign-up failed: ${status}`);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".grid-canvas .cell", { timeout: 15000 });
  await page.evaluate((t) => window.gridSightApp.setSheetTable(t), salesTable());
}
