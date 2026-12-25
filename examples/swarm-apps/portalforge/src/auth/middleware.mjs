// US0253: Auth middleware for the PortalForge suite.
// requireAuth resolves the session cookie to an account and attaches it to the
// request; requireRole checks the account role (owner, writer, reader).
//
// Adapted from GridSight's sessionMiddleware (gridsight/src/api/auth.mjs, US0015)
// and PrakritTattva-v3's requireRole (js/lib/auth.js, US0229).

import { SESSION_COOKIE, SESSION_TTL_MS } from './accounts.mjs';

/**
 * Parse a Cookie header into a plain object.
 * @param {string|undefined} header
 * @returns {Record<string,string>}
 */
export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) {
      try {
        out[name] = decodeURIComponent(value);
      } catch {
        out[name] = value;
      }
    }
  }
  return out;
}

/** True when the request came over HTTPS (directly or via a proxy header). */
export function isSecureRequest(req) {
  if (process.env.NODE_ENV === 'production') return true;
  if (req?.headers?.['x-forwarded-proto'] === 'https') return true;
  return Boolean(req?.socket?.encrypted);
}

/**
 * Build the session cookie string.
 * HttpOnly, SameSite=Lax, Path=/; Secure when NODE_ENV=production or HTTPS.
 * @param {string} token
 * @param {{maxAgeMs?:number, secure?:boolean}} [options]
 * @returns {string}
 */
export function sessionCookie(token, { maxAgeMs = SESSION_TTL_MS, secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Build the cookie that clears the session cookie.
 * @param {{secure?:boolean}} [options]
 * @returns {string}
 */
export function clearSessionCookie({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Middleware factory: resolves the session cookie and attaches the account.
 * @param {{getSession:(token:string)=>object|null}} store
 * @returns {(req:any, res:any, next:Function)=>void}
 */
export function requireAuth(store) {
  return function requireAuthMiddleware(req, res, next) {
    const cookies = parseCookies(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE];
    const account = token ? store.getSession(token) : null;
    req.account = account ?? null;
    req.sessionToken = token ?? null;
    if (!account) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not authenticated' }));
      return;
    }
    next();
  };
}

/**
 * Middleware factory: only lets accounts with the given role through.
 * @param {string|string[]} role one role or a list of accepted roles
 * @returns {(req:any, res:any, next:Function)=>void}
 */
export function requireRole(role) {
  const allowed = Array.isArray(role) ? role : [role];
  return function requireRoleMiddleware(req, res, next) {
    const account = req?.account ?? req?.user ?? null;
    if (!account) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not authenticated' }));
      return;
    }
    if (!allowed.includes(account.role)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'forbidden' }));
      return;
    }
    next();
  };
}

export default { requireAuth, requireRole, parseCookies, sessionCookie, clearSessionCookie };
