// US0351: Common tutorial setup for the PortalForge how-to videos.
//
// - BASE: the URL of the demo copy of the app.
// - The demo server is started here (when DEMO_BASE is not set) so that
//   `node media/tutorials/run.mjs tNN` works with nothing else running.
// - demoSignIn(page, role) signs in through the app's own login API, so no
//   password is ever typed on screen.
//
// The demo copy uses its own data folder (media/tutorials/demo-data) and is
// seeded with demo accounts and sample content by seed.mjs.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createAndSeedDemoDb } from "./seed.mjs";

/** Port for the demo server (the app's own default port). */
// Each checkout gets its own port, so how-to videos recorded at the same time in different worktrees do not share
// (and stop) one server: 4701 in the main checkout, 4702-4899 in .stitap-worktrees/<card>. DEMO_PORT overrides.
const WT = (import.meta.url.match(/\.stitap-worktrees\/([^/]+)\//) ?? [])[1];
export const DEFAULT_PORT = Number(process.env.DEMO_PORT) || (WT ? 4702 + ([...WT].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 198) : 4701);

/** BASE URL of the demo server. */
export const BASE = process.env.DEMO_BASE ?? `http://localhost:${DEFAULT_PORT}`;

/** Demo accounts (see seed.mjs). */
const DEMO_LOGINS = {
  owner: { email: "demo@example.com", password: "demo123456" },
  reader: { email: "reader@example.com", password: "demo123456" },
};

let serverProcess = null;
let startPromise = null;

/**
 * Start the demo server (unless DEMO_BASE points at a running one) and wait
 * until it answers. Safe to call more than once.
 * @returns {Promise<string>} the BASE URL
 */
export function startDemoServer() {
  if (process.env.DEMO_BASE) return Promise.resolve(process.env.DEMO_BASE);
  if (startPromise) return startPromise;

  startPromise = (async () => {
    // Reuse a demo server that is already answering on the port (e.g. left
    // over from a previous run) instead of failing with EADDRINUSE.
    try {
      const response = await fetch(`${BASE}/`);
      if (response.ok) return BASE;
    } catch {
      // nothing running yet
    }

    const serverPath = join(process.cwd(), "server.mjs");
    const dataDir = join(process.cwd(), "media", "tutorials", "demo-data");
    mkdirSync(dataDir, { recursive: true });

    // Seed the demo database (idempotent).
    const dbPath = join(dataDir, "portalforge.sqlite");
    console.log("Seeding demo database...");
    createAndSeedDemoDb(dbPath).close();

    serverProcess = spawn("node", [serverPath, `--port=${DEFAULT_PORT}`], {
      env: {
        ...process.env,
        PORTALFORGE_DB_PATH: dbPath,
        DATA_DIR: dataDir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    serverProcess.stdout?.on("data", () => {});
    serverProcess.stderr?.on("data", (chunk) => process.stderr.write(chunk));
    // Do not keep the parent process alive because of the demo server: the
    // recorder exits on its own and the exit handler below stops the child.
    serverProcess.unref();
    serverProcess.stdout?.unref();
    serverProcess.stderr?.unref();

    // Wait for the server to answer.
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await fetch(`${BASE}/`);
        if (response.ok) return BASE;
      } catch {
        // not up yet
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    throw new Error(`Demo server failed to start on ${BASE}`);
  })();

  return startPromise;
}

/**
 * Sign in through the app's own login API.
 * @param {import('playwright').Page} page
 * @param {string} [role] "owner" or "reader"
 */
export async function demoSignIn(page, role = "owner") {
  const base = await startDemoServer();
  const login = DEMO_LOGINS[role] ?? DEMO_LOGINS.owner;

  const response = await page.request.post(`${base}/api/auth/login`, {
    data: { email: login.email, password: login.password },
  });
  if (!response.ok()) {
    throw new Error(`Login failed: ${response.status()}`);
  }

  // Verify the session cookie works.
  const meResponse = await page.request.get(`${base}/api/auth/me`);
  if (!meResponse.ok()) {
    throw new Error("Sign in failed - not authenticated");
  }

  // Reload so the page renders in its signed-in state (the suite menu only
  // shows the owner-only Settings link once /api/auth/me succeeds).
  await page.goto(base, { waitUntil: "load" });
  await page.locator(".tool-grid").waitFor({ state: "visible", timeout: 20000 });
}

// Stop the demo server when the recorder exits.
process.on("exit", () => {
  if (serverProcess) serverProcess.kill();
});
