// POST /api/login route with scrypt verification and cookie session (US00115).
// Reuses auth primitives from src/auth/auth.mjs and src/api/auth.mjs.

import { HttpError } from '../../http/router.mjs';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX,
  createRateLimiter,
  parseCookies,
} from '../../auth/auth.mjs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateLoginBody(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'a valid email is required');
  if (!password) throw new HttpError(400, 'password is required');
  return { email, password };
}

function clientKey(req) {
  return req.socket?.remoteAddress ?? 'unknown';
}

// Session cookie with HttpOnly, Secure, SameSite=Lax as required by US00115.
function loginSessionCookie(token, { maxAgeMs = SESSION_TTL_MS } = {}) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

/**
 * Register the POST /api/login route on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {ReturnType<import('../../auth/auth.mjs').createAuthStore>} store
 */
export function registerLoginRoute(router, store) {
  const limiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_MAX });

  function checkRateLimit(req) {
    if (!limiter.check(clientKey(req))) {
      throw new HttpError(429, 'too many requests, try again later');
    }
  }

  router.post('/api/login', async (req, res) => {
    checkRateLimit(req);
    const { email, password } = validateLoginBody(req.body);
    const user = store.login(email, password);
    if (!user) throw new HttpError(401, 'invalid email or password');
    const token = store.createSession(user.id);
    res.setHeader('set-cookie', loginSessionCookie(token));
    // Use email prefix as name since the users table doesn't have a name column.
    const name = user.email.split('@')[0];
    res.status(200).json({ user: { id: user.id, email: user.email, name } });
  });

  return router;
}