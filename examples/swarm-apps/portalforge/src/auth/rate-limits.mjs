// US0263: API key usage counting and rate-limit plans.
// Provides checkRateLimit(keyPrefix) middleware that enforces per-minute and daily
// rate limits based on the key's plan, using a sliding window backed by the
// rate_limit_windows table. Includes a controllable timeProvider for testing.

import { getDb } from '../db/database.mjs';
import { extractPrefix } from './api-keys.mjs';

/**
 * Default time provider using Date.now().
 * Can be replaced in tests with a controllable function.
 * @returns {number} current time in milliseconds since epoch
 */
export function defaultTimeProvider() {
  return Date.now();
}

/**
 * Get the start of the current minute window (truncated to minute boundary).
 * @param {number} timestampMs
 * @returns {number}
 */
export function minuteWindowStart(timestampMs) {
  return Math.floor(timestampMs / 60000) * 60000;
}

/**
 * Get the start of the current day window (truncated to day boundary, UTC).
 * @param {number} timestampMs
 * @returns {number}
 */
export function dayWindowStart(timestampMs) {
  const date = new Date(timestampMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/**
 * Check and increment the rate limit window for a key.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} keyId
 * @param {number} windowStart
 * @param {string} windowType 'minute' | 'day'
 * @param {number} limit
 * @param {() => number} timeProvider
 * @returns {{allowed: boolean, count: number, retryAfterMs: number}}
 */
function checkAndIncrementWindow(db, keyId, windowStart, windowType, limit, timeProvider) {
  const row = db
    .prepare(
      `SELECT count FROM rate_limit_windows
       WHERE key_id = ? AND window_start = ? AND window_type = ?`,
    )
    .get(keyId, windowStart, windowType);

  const currentCount = row ? Number(row.count) : 0;

  if (currentCount >= limit) {
    // Calculate retry-after: time until the window resets
    const windowDuration = windowType === 'minute' ? 60000 : 86400000;
    const retryAfterMs = windowStart + windowDuration - timeProvider();
    return { allowed: false, count: currentCount, retryAfterMs: Math.max(0, retryAfterMs) };
  }

  // Increment or insert the window count
  if (row) {
    db.prepare(
      `UPDATE rate_limit_windows SET count = count + 1
       WHERE key_id = ? AND window_start = ? AND window_type = ?`,
    ).run(keyId, windowStart, windowType);
  } else {
    db.prepare(
      `INSERT INTO rate_limit_windows (key_id, window_start, window_type, count)
       VALUES (?, ?, ?, 1)`,
    ).run(keyId, windowStart, windowType);
  }

  return { allowed: true, count: currentCount + 1, retryAfterMs: 0 };
}

/**
 * Rate limit check result.
 * @typedef {Object} RateLimitResult
 * @property {boolean} allowed - Whether the request is allowed
 * @property {number} [retryAfterMs] - Milliseconds until the next request would be allowed (when not allowed)
 * @property {string} [planId] - The plan ID of the key
 * @property {number} [usageCount] - The updated usage count of the key
 * @property {string} [error] - Error message when not allowed (e.g., 'revoked', 'rate_limited')
 */

/**
 * Middleware function to check rate limits for an API key by prefix.
 * Looks up the key, verifies it's not revoked, fetches its plan, and enforces
 * sliding-window per-minute and daily limits.
 *
 * @param {string} keyPrefix - The 8-character prefix of the API key
 * @param {{timeProvider?: () => number, db?: import('node:sqlite').DatabaseSync}} [options]
 * @returns {RateLimitResult}
 */
export function checkRateLimit(keyPrefix, { timeProvider = defaultTimeProvider, db = getDb() } = {}) {
  const prefix = String(keyPrefix ?? '').trim();
  if (!prefix) {
    return { allowed: false, error: 'missing_prefix' };
  }

  const now = timeProvider();

  // Look up the key by prefix
  const keyRow = db
    .prepare(
      `SELECT id, revoked, plan_id, usage_count
       FROM api_keys WHERE prefix = ?`,
    )
    .get(prefix);

  if (!keyRow) {
    return { allowed: false, error: 'not_found' };
  }

  if (keyRow.revoked) {
    return { allowed: false, error: 'revoked' };
  }

  const keyId = keyRow.id;
  const planId = keyRow.plan_id ?? 'free';

  // Fetch the rate limit plan
  const planRow = db
    .prepare('SELECT rpm, rpd FROM rate_limit_plans WHERE id = ?')
    .get(planId);

  if (!planRow) {
    // Plan not found, fall back to free plan limits
    return { allowed: false, error: 'plan_not_found' };
  }

  const rpm = Number(planRow.rpm);
  const rpd = Number(planRow.rpd);

  // Calculate window starts
  const minuteStart = minuteWindowStart(now);
  const dayStart = dayWindowStart(now);

  // Check per-minute limit
  const minuteResult = checkAndIncrementWindow(db, keyId, minuteStart, 'minute', rpm, timeProvider);
  if (!minuteResult.allowed) {
    return {
      allowed: false,
      error: 'rate_limited',
      retryAfterMs: minuteResult.retryAfterMs,
      planId,
    };
  }

  // Check daily limit
  const dayResult = checkAndIncrementWindow(db, keyId, dayStart, 'day', rpd, timeProvider);
  if (!dayResult.allowed) {
    return {
      allowed: false,
      error: 'rate_limited',
      retryAfterMs: dayResult.retryAfterMs,
      planId,
    };
  }

  // Both limits passed - increment the key's usage_count
  db.prepare(
    `UPDATE api_keys SET usage_count = usage_count + 1 WHERE id = ?`,
  ).run(keyId);

  const newUsageCount = Number(keyRow.usage_count) + 1;

  return {
    allowed: true,
    planId,
    usageCount: newUsageCount,
  };
}

/**
 * Get the rate limit plan by ID.
 * @param {string} planId
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {{id:string,name:string,rpm:number,rpd:number}|null}
 */
export function getPlan(planId, db = getDb()) {
  const row = db.prepare('SELECT id, name, rpm, rpd FROM rate_limit_plans WHERE id = ?').get(planId);
  return row ? { id: row.id, name: row.name, rpm: Number(row.rpm), rpd: Number(row.rpd) } : null;
}

/**
 * List all rate limit plans.
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Array<{id:string,name:string,rpm:number,rpd:number}>}
 */
export function listPlans(db = getDb()) {
  return db
    .prepare('SELECT id, name, rpm, rpd FROM rate_limit_plans ORDER BY rpm, rpd')
    .all()
    .map((row) => ({ id: row.id, name: row.name, rpm: Number(row.rpm), rpd: Number(row.rpd) }));
}

/**
 * Create or update a rate limit plan (for custom plans).
 * @param {string} id
 * @param {string} name
 * @param {number} rpm
 * @param {number} rpd
 * @param {import('node:sqlite').DatabaseSync} [db]
 */
export function upsertPlan(id, name, rpm, rpd, db = getDb()) {
  db.prepare(
    `INSERT INTO rate_limit_plans (id, name, rpm, rpd)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, rpm = excluded.rpm, rpd = excluded.rpd`,
  ).run(id, name, rpm, rpd);
}

/**
 * Clean up old rate limit windows (older than the given age).
 * @param {number} maxAgeMs - Maximum age of windows to keep (default: 2 days)
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {number} Number of rows deleted
 */
export function cleanupOldWindows(maxAgeMs = 2 * 86400000, db = getDb()) {
  const cutoff = defaultTimeProvider() - maxAgeMs;
  const info = db
    .prepare('DELETE FROM rate_limit_windows WHERE window_start < ?')
    .run(cutoff);
  return Number(info.changes ?? 0);
}

export default {
  checkRateLimit,
  getPlan,
  listPlans,
  upsertPlan,
  cleanupOldWindows,
  defaultTimeProvider,
  minuteWindowStart,
  dayWindowStart,
};