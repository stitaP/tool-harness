// Fixed-window rate limiter for auth endpoints.
// Adapted from portalforge/src/auth/rate-limit.mjs.

export const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000;
export const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 20;

export function createRateLimiter({ windowMs = RATE_LIMIT_WINDOW_MS, max = RATE_LIMIT_MAX } = {}) {
  const hits = new Map();

  return {
    windowMs,
    max,
    check(key) {
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
        return false;
      }
      return true;
    },
    reset(key) {
      if (key === undefined) hits.clear();
      else hits.delete(key);
    },
  };
}

export function clientKey(req) {
  return req?.socket?.remoteAddress ?? req?.headers?.['x-forwarded-for'] ?? 'unknown';
}

export default createRateLimiter;
