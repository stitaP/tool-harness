/** Start BuildBanyan inside a GitHub Codespace, on the repository that is open there. Run by .devcontainer (harness github setup). */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env, home = env.STITAP_ROOT ?? join(homedir(), ".stitap"), port = Number(env.BB_PORT ?? 7420), harness = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "harness.mjs");
const up = () => fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false);
mkdirSync(home, { recursive: true });
// GitHub may pass its own address for this port on to the app, which answers only names it knows
const name = `${env.CODESPACE_NAME}-${port}.${env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`, outside = env.CODESPACE_NAME && /^[\w.-]+$/.test(name) ? `server:\n  allowed_hosts: [${JSON.stringify(name)}]\n` : "";
const cfg = join(home, "config.yaml"), dot = join(home, ".env");
if (!existsSync(cfg)) writeFileSync(cfg, `model:\n  provider: openai\n  base_url: ${JSON.stringify(env.BUILDBANYAN_URL ?? "")}\n  name: ${JSON.stringify(env.BUILDBANYAN_MODEL ?? "")}\n  api_key_env: BUILDBANYAN_KEY\n${outside}`);
if (env.BUILDBANYAN_KEY) { const rest = existsSync(dot) ? readFileSync(dot, "utf8").split("\n").filter((l) => l && !l.startsWith("BUILDBANYAN_KEY=")) : []; writeFileSync(dot, [...rest, `BUILDBANYAN_KEY=${env.BUILDBANYAN_KEY}`, ""].join("\n"), { mode: 0o600 }); }
else console.log("No key yet. Add BUILDBANYAN_KEY to your Codespaces secrets on GitHub, or add a key in the app: Studio, API Console.");
if (await up()) console.log("BuildBanyan is already running."); else {
  const log = openSync(join(home, "cloud.log"), "a"), child = { ...env, STITAP_ROOT: home }; delete child.BUILDBANYAN_KEY;   // the app reads it from its own file; commands the agent runs do not get it
  spawn(process.execPath, [harness, "serve", "--port", String(port)], { cwd: process.cwd(), env: child, detached: true, stdio: ["ignore", log, log] }).unref();
  let ok = false; for (let i = 0; i < 60 && !(ok = await up()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!ok) { console.error(`BuildBanyan did not start. See ${join(home, "cloud.log")}`); process.exit(1); }
  console.log("BuildBanyan is running. Open the Ports tab and choose BuildBanyan. Only you can open it, unless you make the port public. Keep it private.");
}
