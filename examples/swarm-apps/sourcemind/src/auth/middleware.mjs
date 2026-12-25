// Auth cookie and request helpers for SourceMind.
// Adapted from portalforge/src/auth/middleware.mjs.

import { SESSION_COOKIE, SESSION_TTL_MS } from './accounts.mjs';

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

export function isSecureRequest(req) {
  if (process.env.NODE_ENV === 'production') return true;
  if (req?.headers?.['x-forwarded-proto'] === 'https') return true;
  return Boolean(req?.socket?.encrypted);
}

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

export function resolveAccount(req, store) {
  const cookies = parseCookies(req?.headers?.cookie);
  const token = cookies[SESSION_COOKIE];
  const account = token ? store.getSession(token) : null;
  req.account = account ?? null;
  req.sessionToken = token ?? null;
  return account;
}

export function requireAuth(store) {
  return function requireAuthMiddleware(req, res, next) {
    const account = resolveAccount(req, store);
    if (!account) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not authenticated' }));
      return;
    }
    next();
  };
}
