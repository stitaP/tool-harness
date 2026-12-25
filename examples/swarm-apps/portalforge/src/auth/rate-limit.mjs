// US0253: In-memory fixed-window rate limiter for the auth endpoints.
// Adapted from GridSight's createRateLimiter (gridsight/src/auth/auth.mjs, US0015).

// TODO_OWNER: the card gives "e.g., 10 requests per minute per IP" as the
// default; both values are overridable through the environment.
export const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000;
export const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 10;

/**
 * Create a fixed-window rate limiter.
 * @param {{windowMs?:number, max?:number}} [options]
 * @returns {{windowMs:number, max:number, check:(key:string)=>boolean, reset:(key?:string)=>void}}
 */
export function createRateLimiter({ windowMs = RATE_LIMIT_WINDOW_MS, max = RATE_LIMIT_MAX } = {}) {
  const hits = new Map(); // key -> { count, resetAt }

  return {
    windowMs,
    max,
    /**
     * Register a hit for `key`.
     * @param {string} key
     * @returns {boolean} true when allowed, false when the limit is exceeded
     */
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
    /** Forget one key (or all keys when omitted). */
    reset(key) {
      if (key === undefined) hits.clear();
      else hits.delete(key);
    },
  };
}

/**
 * Client key for a request: the remote IP address.
 * @param {import('node:http').IncomingMessage} req
 * @returns {string}
 */
export function clientKey(req) {
  return req?.socket?.remoteAddress ?? req?.headers?.['x-forwarded-for'] ?? 'unknown';
}

export default createRateLimiter;
