// Shared helpers for the team-app tutorials. They run against a demo copy of the console (its own data folder), with
// demo accounts whose random passwords live in a local file outside the project; password fields only ever show dots.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
export const MB = process.env.DEMO_URL ?? "http://127.0.0.1:4502";
const FILE = process.env.DEMO_ACCOUNTS ?? "/tmp/demo-accounts.json";
export const PEOPLE = {
  owner: { name: "Meera (owner)", login: "owner@oatember.example" }, sales: { name: "Anil (sales)", login: "9000000101" }, support: { name: "Divya (support)", login: "9000000102" },
  finance: { name: "Farah (finance)", login: "9000000103" }, procurement: { name: "Prakash (procurement)", login: "9000000104" }, delivery: { name: "Dinesh (delivery)", login: "9000000105" }, transport: { name: "Teja (transport)", login: "9000000106" },
};
export function accounts() {
  if (existsSync(FILE)) return JSON.parse(readFileSync(FILE, "utf8"));
  const a = Object.fromEntries(Object.keys(PEOPLE).map((r) => [r, randomBytes(9).toString("base64url")]));
  writeFileSync(FILE, JSON.stringify(a), { mode: 0o600 }); return a;
}
/** Make sure the demo accounts exist and are approved, reset the sample data, and sign in as `role`. */
export async function demoSignIn(page, role, calls = []) {
  const pw = accounts(), R = page.request;
  const me = await (await R.get(`${MB}/api/auth/me`)).json();
  if (me.firstRun) await R.post(`${MB}/api/auth/register`, { data: { ...PEOPLE.owner, password: pw.owner } });
  await R.post(`${MB}/api/auth/login`, { data: { login: PEOPLE.owner.login, password: pw.owner } });
  const st = (await (await R.get(`${MB}/api/state`)).json()).state;
  for (const [r, p] of Object.entries(PEOPLE)) {
    if (r === "owner") continue;
    let u = st.users.find((x) => x.login === p.login);
    if (!u) { await R.post(`${MB}/api/auth/register`, { data: { ...p, password: pw[r], role: r } }); u = (await (await R.get(`${MB}/api/state`)).json()).state.users.find((x) => x.login === p.login); }
    if (u.status !== "active") await R.post(`${MB}/api/users/decide`, { data: { id: u.id, status: "active", role: r } });
  }
  await R.post(`${MB}/api/reset`);
  for (const [path, body] of calls) await R.post(`${MB}/api/${path}`, { data: body });
  const after = (await (await R.get(`${MB}/api/state`)).json()).state;
  if (role !== "owner") { await R.post(`${MB}/api/auth/logout`); if (role) await R.post(`${MB}/api/auth/login`, { data: { login: PEOPLE[role].login, password: pw[role] } }); }
  await page.goto(`${MB}/m/${process.env.VERTICAL === "1" ? "" : "?frame"}`); await page.waitForTimeout(1600);
  return after;
}
export const tabTo = (h, id) => h.click(`[data-nav="${id}"]`, { after: 1100 });
