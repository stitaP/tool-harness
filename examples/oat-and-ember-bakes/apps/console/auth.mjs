// Accounts for the Oat & Ember console: registration, owner approval, login sessions and role permissions.
// Passwords are stored as scrypt hashes with a per-user salt (never in plain text); sessions are random tokens in an
// HttpOnly, SameSite=Strict cookie. The first account becomes the owner; later accounts wait for the owner's approval.
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";

export const ROLES = {
  owner: { label: "Owner", app: "Everything, users and settings" },
  sales: { label: "Sales team", app: "Orders, leads and targets" },
  support: { label: "Customer support", app: "Tickets, chat and refund requests" },
  finance: { label: "Finance team", app: "Payments, statements and refunds" },
  procurement: { label: "Procurement team", app: "Vendors, auctions and lab reports" },
  delivery: { label: "Delivery team", app: "My deliveries with delivery codes" },
  transport: { label: "Transportation team", app: "Vans, routes and pickups" },
};

/** Which roles may call each API action (owner may call everything). Anything not listed is owner-only. */
export const PERMS = {
  "GET /api/state": "*", "POST /api/search": "*", "POST /api/chat": ["sales", "support"], "POST /api/chat/reset": ["sales", "support"],
  "POST /api/shop/order": ["sales", "support"], "POST /api/crm": ["sales"], "POST /api/crm/update": ["sales", "support"], "POST /api/trends": [],
  "POST /api/payments/manual": ["finance", "sales"], "POST /api/payments/statement": ["finance"],
  "POST /api/refunds/request": ["support", "sales"], "POST /api/claims/decide": ["finance"], "POST /api/orders/check-paytm": ["finance", "sales", "support"], "POST /api/refunds/decide": ["finance"], "POST /api/refunds/paid": ["finance"],
  "POST /api/production": [], "POST /api/vendors": ["procurement"], "POST /api/vendors/qualify": ["procurement"],
  "POST /api/auctions": ["procurement"], "POST /api/auctions/bid": ["procurement"], "POST /api/auctions/end": ["procurement"], "POST /api/auctions/cancel": ["procurement"],
  "POST /api/reports": ["procurement"], "POST /api/reports/review": ["procurement"],
  "POST /api/pickups": ["procurement", "transport"], "POST /api/pickups/assign": ["transport"], "POST /api/pickups/collect": ["transport", "procurement"], "POST /api/pickups/cancel": ["transport", "procurement"],
  "POST /api/transport/advance": ["transport", "procurement"], "POST /api/fleet/plan": ["transport", "delivery"],
  "POST /api/deliveries/dispatch": ["delivery", "transport"], "POST /api/deliveries/deliver": ["delivery"], "POST /api/deliveries/fail": ["delivery"], "POST /api/deliveries/retry": ["delivery", "transport", "support"],
  "POST /api/tickets": ["support", "sales"], "POST /api/tickets/assign": ["support"], "POST /api/tickets/reply": ["support"], "POST /api/tickets/resolve": ["support"], "POST /api/tickets/reopen": ["support"],
  "POST /api/targets": [],
};
export function allowed(role, key) { if (role === "owner") return true; const p = PERMS[key]; return p === "*" || (Array.isArray(p) && p.includes(role)); }

const hash = (pw, salt) => scryptSync(pw, salt, 64).toString("hex");
const SESSION_MS = 12 * 3600_000;

export class Accounts {
  constructor(file) { this.file = file; this.users = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []; this.sessions = new Map(); }
  save() { const tmp = this.file + ".tmp"; writeFileSync(tmp, JSON.stringify(this.users, null, 2), { mode: 0o600 }); renameSync(tmp, this.file); }
  public(u) { return u && { id: u.id, name: u.name, login: u.login, role: u.role, status: u.status, created_at: u.created_at, team: ROLES[u.role]?.label }; }
  register({ name, login, password, role }) {
    name = String(name ?? "").trim(); login = String(login ?? "").trim().toLowerCase();
    if (name.length < 2) throw new Error("enter your name");
    if (!/^[6-9]\d{9}$/.test(login) && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(login)) throw new Error("log in with a 10-digit mobile number or an email address");
    if (String(password ?? "").length < 8) throw new Error("the password needs at least 8 characters");
    if (this.users.some((u) => u.login === login)) throw new Error("an account with this login already exists");
    const first = this.users.length === 0;
    if (!first && !ROLES[role]) throw new Error("choose your team");
    if (!first && role === "owner") throw new Error("only the first account is the owner; the owner can make others owners");
    const salt = randomBytes(16).toString("hex");
    const u = { id: `U-${String(this.users.length + 1).padStart(3, "0")}`, name, login, role: first ? "owner" : role, status: first ? "active" : "pending", salt, hash: hash(password, salt), created_at: new Date().toISOString() };
    this.users.push(u); this.save();
    return this.public(u);
  }
  login(login, password) {
    const u = this.users.find((x) => x.login === String(login ?? "").trim().toLowerCase());
    const ok = u && timingSafeEqual(Buffer.from(hash(String(password ?? ""), u.salt), "hex"), Buffer.from(u.hash, "hex"));
    if (!ok) throw new Error("wrong login or password");
    if (u.status === "pending") throw new Error("your account is waiting for the owner's approval");
    if (u.status === "disabled") throw new Error("this account is switched off; ask the owner");
    const token = randomBytes(32).toString("hex");
    this.sessions.set(token, { id: u.id, until: Date.now() + SESSION_MS });
    return { token, user: this.public(u) };
  }
  fromToken(token) {
    const s = token && this.sessions.get(token); if (!s) return null;
    if (s.until < Date.now()) { this.sessions.delete(token); return null; }
    const u = this.users.find((x) => x.id === s.id); return u && u.status === "active" ? u : null;
  }
  logout(token) { this.sessions.delete(token); }
  decide(id, { status, role }) {
    const u = this.users.find((x) => x.id === id); if (!u) throw new Error("unknown user");
    if (role) { if (!ROLES[role]) throw new Error("unknown role"); u.role = role; }
    if (status) { if (!["active", "disabled"].includes(status)) throw new Error("bad status"); if (u.role === "owner" && status === "disabled" && this.users.filter((x) => x.role === "owner" && x.status === "active").length < 2) throw new Error("keep at least one active owner"); u.status = status; }
    if (status === "disabled") for (const [t, s] of this.sessions) if (s.id === id) this.sessions.delete(t);
    this.save(); return this.public(u);
  }
  list() { return this.users.map((u) => this.public(u)); }
}

export const cookieOf = (req) => Object.fromEntries((req.headers.cookie ?? "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]))["cc_session"];
export const setCookie = (token, maxAgeS) => `cc_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeS}`;
