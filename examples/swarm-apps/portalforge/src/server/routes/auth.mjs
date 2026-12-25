// US0253: HTTP routes for the PortalForge account system.
//   POST /api/auth/signup -> 201 {account: {id, email, role}}
//   POST /api/auth/login  -> 200 {account} + session cookie | 401
//   POST /api/auth/logout -> 200 {ok:true} + cleared cookie
//   GET  /api/auth/me     -> 200 {account} | 401
//
// Adapted from GridSight's auth API (gridsight/src/api/auth.mjs, US0015):
// per-IP rate limiting on the auth endpoints and opaque session cookies.

import { createAccounts, SESSION_COOKIE } from '../../auth/accounts.mjs';
import { createRateLimiter, clientKey } from '../../auth/rate-limit.mjs';
import {
  clearSessionCookie,
  parseCookies,
  requireAuth,
  sessionCookie,
} from '../../auth/middleware.mjs';

const AUTH_PREFIX = '/api/auth';

/**
 * Read and parse a JSON request body.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<object>}
 */
export async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(payload));
}

function appendCookie(res, cookie) {
  const existing = res.getHeader('set-cookie');
  if (!existing) {
    res.setHeader('set-cookie', [cookie]);
    return;
  }
  const list = Array.isArray(existing) ? existing : [existing];
  res.setHeader('set-cookie', [...list, cookie]);
}

/**
 * Create the auth route handler.
 *
 * @param {{db?:object, store?:object, limiter?:object}} [options]
 *   db: open SQLite database (defaults to the shared PortalForge database)
 *   store: account store (defaults to createAccounts(db))
 *   limiter: rate limiter (defaults to createRateLimiter())
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createAuthRoutes(options = {}) {
  const db = options.db ?? options.store?.db ?? null;
  const store = options.store ?? (db ? createAccounts(db) : null);
  if (!store) {
    throw new Error('createAuthRoutes needs a db or a store');
  }
  const limiter = options.limiter ?? createRateLimiter();

  function limited(req, res, endpoint) {
    const key = `${clientKey(req)}:${endpoint}`;
    if (limiter.check(key)) return true;
    sendJson(res, 429, { error: 'too many requests, try again later' });
    return false;
  }

  async function signup(req, res) {
    if (!limited(req, res, 'signup')) return;
    const body = await readJsonBody(req);
    const account = store.signup(body?.email, body?.password);
    sendJson(res, 201, { account });
  }

  async function login(req, res) {
    if (!limited(req, res, 'login')) return;
    const body = await readJsonBody(req);
    const account = store.login(body?.email, body?.password);
    if (!account) {
      sendJson(res, 401, { error: 'invalid email or password' });
      return;
    }
    const { token } = store.createSession(account.id);
    const secure = req?.socket?.encrypted === true
      || req?.headers?.['x-forwarded-proto'] === 'https'
      || process.env.NODE_ENV === 'production';
    appendCookie(res, sessionCookie(token, { secure }));
    sendJson(res, 200, { account });
  }

  async function logout(req, res) {
    const cookies = parseCookies(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE];
    store.logout(token);
    const secure = req?.socket?.encrypted === true
      || req?.headers?.['x-forwarded-proto'] === 'https'
      || process.env.NODE_ENV === 'production';
    appendCookie(res, clearSessionCookie({ secure }));
    sendJson(res, 200, { ok: true });
  }

  async function me(req, res) {
    const cookies = parseCookies(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE];
    const account = token ? store.getSession(token) : null;
    if (!account) {
      sendJson(res, 401, { error: 'not authenticated' });
      return;
    }
    sendJson(res, 200, { account });
  }

  /**
   * The mounted handler: dispatches on method + path.
   * @param {any} req
   * @param {any} res
   */
  return async function authRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';
    try {
      if (method === 'POST' && pathname === `${AUTH_PREFIX}/signup`) return await signup(req, res);
      if (method === 'POST' && pathname === `${AUTH_PREFIX}/login`) return await login(req, res);
      if (method === 'POST' && pathname === `${AUTH_PREFIX}/logout`) return await logout(req, res);
      if (method === 'GET' && pathname === `${AUTH_PREFIX}/me`) return await me(req, res);
      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the auth routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object, limiter?:object}} [options]
 * @returns {{mount:(path:string, handler:Function)=>void}} the router
 */
export function mountAuthRoutes(router, options = {}) {
  router.mount(AUTH_PREFIX, createAuthRoutes(options));
  return router;
}

export { requireAuth };
export default createAuthRoutes;
