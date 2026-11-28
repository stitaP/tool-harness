// US0405: Accounts for the DineFlow console — registration, owner approval,
// login sessions and role permissions.
// REUSE FIRST: copied from the owner's earlier project
// <tool-harness>/examples/oat-and-ember-bakes/apps/console/auth.mjs
// (scrypt passwords with a per-user salt, first account = owner, owner approval
// for later accounts, random session tokens in an HttpOnly SameSite=Strict
// cookie). Adapted for DineFlow: ROLES now comes from the shared role module
// src/modules/roles.ts (owner, manager, cashier, waiter, head_chef, cook,
// store_keeper, rider — the customer side has no staff login), the session
// cookie is df_session, and the accounts file lives under the data dir as
// users.json.
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { ROLES, ROLE_KEYS, STAFF_ROLES, isRole } from '../../src/modules/roles.ts';

export { ROLES, ROLE_KEYS, STAFF_ROLES, isRole };

/**
 * Which roles may call each API action (owner may call everything).
 * Anything not listed is owner-only. Adapted from the example's PERMS table:
 * the DineFlow console's staff apps are gated per role app instead, so the
 * only shared entries here are the auth endpoints (anyone) and the account
 * management endpoints (owner only).
 */
export const PERMS = {
  'GET /api/auth/me': '*',
  'POST /api/auth/register': '*',
  'POST /api/auth/login': '*',
  'POST /api/auth/logout': '*',
  'GET /api/users': ['owner', 'manager'],
  'POST /api/users/decide': ['owner'],
};
export function allowed(role, key) {
  if (role === 'owner') return true;
  const p = PERMS[key];
  return p === '*' || (Array.isArray(p) && p.includes(role));
}

const hash = (pw, salt) => scryptSync(pw, salt, 64).toString('hex');
const SESSION_MS = 12 * 3600_000;

export class Accounts {
  constructor(file) {
    this.file = file;
    this.users = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    this.sessions = new Map();
  }
  save() {
    const tmp = this.file + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.users, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
  public(u) {
    return u && {
      id: u.id,
      name: u.name,
      login: u.login,
      role: u.role,
      status: u.status,
      created_at: u.created_at,
      team: ROLES[u.role]?.label,
    };
  }
  register({ name, login, password, role }) {
    name = String(name ?? '').trim();
    login = String(login ?? '').trim().toLowerCase();
    if (name.length < 2) throw new Error('enter your name');
    if (!/^[6-9]\d{9}$/.test(login) && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(login))
      throw new Error('log in with a 10-digit mobile number or an email address');
    if (String(password ?? '').length < 8) throw new Error('the password needs at least 8 characters');
    if (this.users.some((u) => u.login === login)) throw new Error('an account with this login already exists');
    const first = this.users.length === 0;
    if (!first && !ROLES[role]) throw new Error('choose your role');
    if (!first && role === 'owner') throw new Error('only the first account is the owner; the owner can make others owners');
    if (!first && role === 'customer') throw new Error('customers do not get a staff account');
    const salt = randomBytes(16).toString('hex');
    const u = {
      id: `U-${String(this.users.length + 1).padStart(3, '0')}`,
      name,
      login,
      role: first ? 'owner' : role,
      status: first ? 'active' : 'pending',
      salt,
      hash: hash(password, salt),
      created_at: new Date().toISOString(),
    };
    this.users.push(u);
    this.save();
    return this.public(u);
  }
  login(login, password) {
    const u = this.users.find((x) => x.login === String(login ?? '').trim().toLowerCase());
    const ok = u && timingSafeEqual(Buffer.from(hash(String(password ?? ''), u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
    if (!ok) throw new Error('wrong login or password');
    if (u.status === 'pending') throw new Error("your account is waiting for the owner's approval");
    if (u.status === 'disabled') throw new Error('this account is switched off; ask the owner');
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, { id: u.id, until: Date.now() + SESSION_MS });
    return { token, user: this.public(u) };
  }
  fromToken(token) {
    const s = token && this.sessions.get(token);
    if (!s) return null;
    if (s.until < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    const u = this.users.find((x) => x.id === s.id);
    return u && u.status === 'active' ? u : null;
  }
  logout(token) {
    this.sessions.delete(token);
  }
  decide(id, { status, role }) {
    const u = this.users.find((x) => x.id === id);
    if (!u) throw new Error('unknown user');
    if (role) {
      if (!ROLES[role]) throw new Error('unknown role');
      if (role === 'customer') throw new Error('customers do not get a staff account');
      u.role = role;
    }
    if (status) {
      if (!['active', 'disabled'].includes(status)) throw new Error('bad status');
      if (u.role === 'owner' && status === 'disabled' && this.users.filter((x) => x.role === 'owner' && x.status === 'active').length < 2)
        throw new Error('keep at least one active owner');
      u.status = status;
    }
    if (status === 'disabled') for (const [t, s] of this.sessions) if (s.id === id) this.sessions.delete(t);
    this.save();
    return this.public(u);
  }
  list() {
    return this.users.map((u) => this.public(u));
  }
}

export const cookieOf = (req) =>
  Object.fromEntries(
    (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim().split('='))
      .filter((p) => p[0]),
  )['df_session'];
export const setCookie = (token, maxAgeS) => `df_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeS}`;
