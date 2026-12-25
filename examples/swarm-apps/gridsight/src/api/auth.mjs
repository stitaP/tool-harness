// GridSight local authentication API (US0015).
// Routes:
//   POST /api/auth/register  { email, password } -> 201 { id, email } + session cookie + CSRF cookie
//   POST /api/auth/login     { email, password } -> 200 { id, email } + session cookie + CSRF cookie | 401
//   POST /api/auth/logout    -> 200 { ok: true }   (clears session cookie)
//   GET  /api/auth/me        -> 200 { id, email } | 401
//
// Security:
//   - passwords hashed with scrypt (per-user salt), see src/auth/auth.mjs
//   - opaque random session tokens in an HttpOnly, SameSite=Strict cookie,
//     persisted in SQLite with a TTL
//   - per-IP fixed-window rate limiting on register/login
//   - double-submit CSRF: state-changing /api/* requests must echo the
//     CSRF cookie value in the CSRF header (default x-csrf-token)

import { HttpError } from '../http/router.mjs';
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  SESSION_COOKIE,
  createRateLimiter,
  csrfCookie,
  csrfMatches,
  clearSessionCookie,
  issueCsrfToken,
  parseCookies,
  sessionCookie,
} from '../auth/auth.mjs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCredentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'a valid email is required');
  if (password.length < 8) throw new HttpError(400, 'password must be at least 8 characters');
  return { email, password };
}

function clientKey(req) {
  return req.socket?.remoteAddress ?? 'unknown';
}

function setAuthCookies(res, token) {
  const csrf = issueCsrfToken();
  const headers = [sessionCookie(token), csrfCookie(csrf)];
  const existing = res.getHeader('set-cookie');
  if (existing) {
    res.setHeader('set-cookie', [...(Array.isArray(existing) ? existing : [existing]), ...headers]);
  } else {
    res.setHeader('set-cookie', headers);
  }
  return csrf;
}

/**
 * Build the auth handlers bound to an auth store (see createAuthStore).
 * @param {ReturnType<import('../auth/auth.mjs').createAuthStore>} store
 */
export function createAuthHandlers(store) {
  const limiter = createRateLimiter();

  function checkRateLimit(req, res) {
    if (!limiter.check(clientKey(req))) {
      res.status(429).json({ error: 'too many requests, try again later', message: 'too many requests, try again later' });
      return false;
    }
    return true;
  }

  return {
    /** POST /api/auth/register */
    async register(req, res) {
      if (!checkRateLimit(req, res)) return;
      const { email, password } = validateCredentials(req.body);
      const user = store.register(email, password);
      const token = store.createSession(user.id);
      setAuthCookies(res, token);
      res.status(201).json({ id: user.id, email: user.email });
    },

    /** POST /api/auth/login */
    async login(req, res) {
      if (!checkRateLimit(req, res)) return;
      const { email, password } = validateCredentials(req.body);
      const user = store.login(email, password);
      if (!user) throw new HttpError(401, 'invalid email or password');
      const token = store.createSession(user.id);
      setAuthCookies(res, token);
      res.status(200).json({ id: user.id, email: user.email });
    },

    /** POST /api/auth/logout */
    async logout(req, res) {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE]) store.destroySession(cookies[SESSION_COOKIE]);
      res.setHeader('set-cookie', clearSessionCookie());
      res.status(200).json({ ok: true });
    },

    /** GET /api/auth/me */
    async me(req, res) {
      const user = req.user;
      if (!user) throw new HttpError(401, 'not authenticated');
      res.json({ id: user.id, email: user.email });
    },
  };
}

/**
 * Session middleware: populates req.user from the session cookie.
 * @param {ReturnType<import('../auth/auth.mjs').createAuthStore>} store
 */
export function sessionMiddleware(store) {
  return (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.user = store.userForSession(cookies[SESSION_COOKIE]) ?? null;
    return next();
  };
}

/**
 * CSRF middleware for state-changing methods: the request must carry the
 * CSRF cookie value in the CSRF header (double-submit cookie pattern).
 * Safe methods (GET/HEAD/OPTIONS) pass through.
 */
export function csrfMiddleware() {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const cookies = parseCookies(req.headers.cookie);
    if (!cookies[CSRF_COOKIE]) return next();
    const header = req.headers[CSRF_HEADER];
    if (!csrfMatches(header, cookies[CSRF_COOKIE])) {
      return next(new HttpError(403, 'missing or invalid CSRF token'));
    }
    // Return the downstream promise so the router can await it. Not returning it
    // leaves the dispatch promise floating: a later handler error becomes an
    // unhandled rejection instead of a response (US0098).
    return next();
  };
}

/**
 * Register the auth routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {ReturnType<import('../auth/auth.mjs').createAuthStore>} store
 */
export function registerAuthRoutes(router, store) {
  const handlers = createAuthHandlers(store);
  router.post('/api/auth/register', handlers.register);
  router.post('/api/auth/login', handlers.login);
  router.post('/api/auth/logout', handlers.logout);
  router.get('/api/auth/me', handlers.me);
  return router;
}
