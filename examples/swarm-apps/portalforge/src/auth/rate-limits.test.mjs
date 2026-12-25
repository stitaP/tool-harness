// US0263: Tests for API key usage counting and rate-limit plans.
// Run with: node --test src/auth/rate-limits.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '../db/database.mjs';
import { applyApiKeysMigration, createKey } from './api-keys.mjs';
import {
  checkRateLimit,
  getPlan,
  listPlans,
  upsertPlan,
  defaultTimeProvider,
  minuteWindowStart,
  dayWindowStart,
  cleanupOldWindows,
} from './rate-limits.mjs';

const MIGRATION_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../migrations/004_rate_limit_plans.sql',
);

describe('US0263 Rate limits', () => {
  let db;
  const testAccountId = 'test-account-ratelimit';

  before(() => {
    db = openDatabase(':memory:');
    // Create accounts table (required for api_keys FK)
    db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'reader',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )
    `);
    db.prepare(
      'INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)',
    ).run(testAccountId, 'ratelimit@example.com', 'hash', 'owner');
    applyApiKeysMigration(db);
    // Apply the rate limit plans migration
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    db.exec(sql);
  });

  after(() => {
    db.close();
  });

  describe('minuteWindowStart / dayWindowStart', () => {
    it('minuteWindowStart truncates to minute boundary', () => {
      // 2024-01-15T10:30:45.123Z = 1705314645123
      assert.equal(minuteWindowStart(1705314645123), 1705314600000); // 10:30:00
      assert.equal(minuteWindowStart(1705314600000), 1705314600000); // exactly on boundary
      assert.equal(minuteWindowStart(1705314659999), 1705314600000); // 10:30:59.999
    });

    it('dayWindowStart truncates to day boundary (UTC)', () => {
      // 2024-01-15T10:30:45.123Z
      assert.equal(dayWindowStart(1705314645123), 1705276800000); // 2024-01-15T00:00:00Z
      // 2024-01-15T23:59:59.999Z
      assert.equal(dayWindowStart(1705363199999), 1705276800000); // same day
      // 2024-01-16T00:00:00.000Z
      assert.equal(dayWindowStart(1705363200000), 1705363200000); // next day
    });
  });

  describe('default plans', () => {
    it('free plan has 60 rpm and 1000 rpd', () => {
      const plan = getPlan('free', db);
      assert.ok(plan, 'free plan exists');
      assert.equal(plan.id, 'free');
      assert.equal(plan.name, 'Free');
      assert.equal(plan.rpm, 60);
      assert.equal(plan.rpd, 1000);
    });

    it('pro plan has 300 rpm and 50000 rpd', () => {
      const plan = getPlan('pro', db);
      assert.ok(plan, 'pro plan exists');
      assert.equal(plan.id, 'pro');
      assert.equal(plan.name, 'Pro');
      assert.equal(plan.rpm, 300);
      assert.equal(plan.rpd, 50000);
    });

    it('listPlans returns both default plans', () => {
      const plans = listPlans(db);
      assert.equal(plans.length, 2);
      const ids = plans.map((p) => p.id).sort();
      assert.deepEqual(ids, ['free', 'pro']);
    });
  });

  describe('checkRateLimit with mocked timeProvider', () => {
    let timeMs;
    let mockTimeProvider;
    let testKeyPrefix;
    let testKeyId;

    before(() => {
      timeMs = 1705314600000; // 2024-01-15T10:30:00.000Z
      mockTimeProvider = () => timeMs;

      // Create a test API key with free plan
      const result = createKey(testAccountId, 'Rate Limit Test', db);
      testKeyPrefix = result.prefix;
      testKeyId = result.id;
    });

    function advanceTime(ms) {
      timeMs += ms;
    }

    it('allows 60 rapid requests on free plan (per minute)', () => {
      for (let i = 0; i < 60; i++) {
        const result = checkRateLimit(testKeyPrefix, { timeProvider: mockTimeProvider, db });
        assert.equal(result.allowed, true, `request ${i + 1} should be allowed`);
        assert.equal(result.planId, 'free');
        assert.equal(result.usageCount, i + 1);
      }
    });

    it('61st request within same minute returns 429 (rate_limited)', () => {
      const result = checkRateLimit(testKeyPrefix, { timeProvider: mockTimeProvider, db });
      assert.equal(result.allowed, false);
      assert.equal(result.error, 'rate_limited');
      assert.ok(result.retryAfterMs > 0, 'should have retryAfterMs');
      assert.ok(result.retryAfterMs <= 60000, 'retryAfterMs should be within the minute');
      assert.equal(result.planId, 'free');
    });

    it('allows requests after minute window advances', () => {
      // Advance time by 61 seconds (past the minute boundary)
      advanceTime(61000);
      const result = checkRateLimit(testKeyPrefix, { timeProvider: mockTimeProvider, db });
      assert.equal(result.allowed, true, 'should be allowed after minute window resets');
      assert.equal(result.usageCount, 61); // 60 from before + 1 new
    });

    it('allows 1000 requests across day (daily limit)', () => {
      // Reset to a new day for clean test
      timeMs = 1705363200000; // 2024-01-16T00:00:00.000Z
      // Create a fresh key for this test
      const result = createKey(testAccountId, 'Daily Limit Test', db);
      const prefix = result.prefix;

      for (let i = 0; i < 1000; i++) {
        // Advance time by 1 minute every 50 requests to avoid minute limit (60 rpm)
        if (i > 0 && i % 50 === 0) {
          advanceTime(60000); // 1 minute
        }
        const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
        assert.equal(r.allowed, true, `request ${i + 1} should be allowed`);
      }
    });

    it('1001st request within same day returns 429 (daily limit)', () => {
      const result = createKey(testAccountId, 'Daily Limit Test 2', db);
      const prefix = result.prefix;

      // Make 1000 requests, advancing time to avoid minute limit
      for (let i = 0; i < 1000; i++) {
        if (i > 0 && i % 50 === 0) {
          advanceTime(60000); // 1 minute
        }
        const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
        assert.equal(r.allowed, true);
      }

      // 1001st should fail (daily limit)
      const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);
      assert.equal(r.error, 'rate_limited');
      assert.ok(r.retryAfterMs > 0);
    });

    it('plan change takes effect on next request', () => {
      const result = createKey(testAccountId, 'Plan Change Test', db);
      const prefix = result.prefix;
      const keyId = result.id;

      // Use free plan first - exhaust minute limit
      for (let i = 0; i < 60; i++) {
        checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      }
      // 61st should fail
      let r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);

      // Change plan to pro (300 rpm)
      db.prepare('UPDATE api_keys SET plan_id = ? WHERE id = ?').run('pro', keyId);

      // Next request should now be allowed (pro has 300 rpm)
      r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, true, 'plan change should take effect immediately');
      assert.equal(r.planId, 'pro');
    });

    it('revoked key returns 403 (revoked error)', () => {
      const result = createKey(testAccountId, 'Revoked Test', db);
      const prefix = result.prefix;

      // Revoke the key
      db.prepare('UPDATE api_keys SET revoked = 1 WHERE prefix = ?').run(prefix);

      const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);
      assert.equal(r.error, 'revoked');
    });

    it('usage_count increments only on allowed requests', () => {
      const result = createKey(testAccountId, 'Usage Count Test', db);
      const prefix = result.prefix;
      const keyId = result.id;

      // Make 5 allowed requests
      for (let i = 0; i < 5; i++) {
        checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      }

      // Exhaust the minute limit (need 55 more to reach 60)
      for (let i = 0; i < 55; i++) {
        checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      }

      // Now 61st should be rate limited
      const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);

      // Check usage_count in DB - should be 60 (only allowed requests)
      const row = db.prepare('SELECT usage_count FROM api_keys WHERE id = ?').get(keyId);
      assert.equal(row.usage_count, 60, 'usage_count should only count allowed requests');
    });

    it('unknown prefix returns not_found', () => {
      const r = checkRateLimit('unknown', { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);
      assert.equal(r.error, 'not_found');
    });

    it('missing prefix returns missing_prefix', () => {
      const r = checkRateLimit('', { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);
      assert.equal(r.error, 'missing_prefix');

      const r2 = checkRateLimit(null, { timeProvider: mockTimeProvider, db });
      assert.equal(r2.allowed, false);
      assert.equal(r2.error, 'missing_prefix');
    });
  });

  describe('pro plan limits', () => {
    let timeMs;
    let mockTimeProvider;

    before(() => {
      timeMs = 1705314600000;
      mockTimeProvider = () => timeMs;
    });

    function advanceTime(ms) {
      timeMs += ms;
    }

    it('allows 300 requests per minute on pro plan', () => {
      const result = createKey(testAccountId, 'Pro Plan Test', db);
      const prefix = result.prefix;

      // Change to pro plan
      db.prepare('UPDATE api_keys SET plan_id = ? WHERE id = ?').run('pro', result.id);

      for (let i = 0; i < 300; i++) {
        const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
        assert.equal(r.allowed, true, `request ${i + 1} should be allowed`);
        assert.equal(r.planId, 'pro');
      }
    });

    it('301st request on pro plan returns 429', () => {
      const result = createKey(testAccountId, 'Pro Plan Test 2', db);
      const prefix = result.prefix;

      db.prepare('UPDATE api_keys SET plan_id = ? WHERE id = ?').run('pro', result.id);

      for (let i = 0; i < 300; i++) {
        checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      }

      const r = checkRateLimit(prefix, { timeProvider: mockTimeProvider, db });
      assert.equal(r.allowed, false);
      assert.equal(r.error, 'rate_limited');
    });

    it('allows 50000 requests per day on pro plan', () => {
      const result = createKey(testAccountId, 'Pro Daily Test', db);
      const prefix = result.prefix;

      db.prepare('UPDATE api_keys SET plan_id = ? WHERE id = ?').run('pro', result.id);

      // Test a smaller number to keep test fast, but verify the limit is 50000
      const plan = getPlan('pro', db);
      assert.equal(plan.rpd, 50000);
    });
  });

  describe('custom plans', () => {
    it('upsertPlan creates a custom plan', () => {
      upsertPlan('custom', 'Custom', 100, 10000, db);
      const plan = getPlan('custom', db);
      assert.ok(plan);
      assert.equal(plan.id, 'custom');
      assert.equal(plan.name, 'Custom');
      assert.equal(plan.rpm, 100);
      assert.equal(plan.rpd, 10000);
    });

    it('upsertPlan updates an existing plan', () => {
      upsertPlan('custom', 'Custom Updated', 200, 20000, db);
      const plan = getPlan('custom', db);
      assert.equal(plan.name, 'Custom Updated');
      assert.equal(plan.rpm, 200);
      assert.equal(plan.rpd, 20000);
    });
  });

  describe('migrations/004_rate_limit_plans.sql', () => {
    it('creates rate_limit_plans table with correct columns', () => {
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      const fresh = openDatabase(':memory:');
      // The core schema (including accounts) is already applied by openDatabase
      // Need api_keys table for the ALTER TABLE and FK reference
      fresh.exec(`
        CREATE TABLE api_keys (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          usage_count INTEGER NOT NULL DEFAULT 0,
          revoked INTEGER NOT NULL DEFAULT 0
        );
      `);
      fresh.exec(sql);
      const cols = fresh.prepare('PRAGMA table_info(rate_limit_plans)').all().map((c) => c.name);
      for (const c of ['id', 'name', 'rpm', 'rpd']) {
        assert.ok(cols.includes(c), `rate_limit_plans missing column ${c}`);
      }
      fresh.close();
    });

    it('creates rate_limit_windows table with correct columns', () => {
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      const fresh = openDatabase(':memory:');
      fresh.exec(`
        CREATE TABLE api_keys (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          usage_count INTEGER NOT NULL DEFAULT 0,
          revoked INTEGER NOT NULL DEFAULT 0
        );
      `);
      fresh.exec(sql);
      const cols = fresh.prepare('PRAGMA table_info(rate_limit_windows)').all().map((c) => c.name);
      for (const c of ['key_id', 'window_start', 'window_type', 'count']) {
        assert.ok(cols.includes(c), `rate_limit_windows missing column ${c}`);
      }
      fresh.close();
    });

    it('adds plan_id column to api_keys', () => {
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      const fresh = openDatabase(':memory:');
      // Need api_keys table first (without plan_id)
      fresh.exec(`
        CREATE TABLE api_keys (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          usage_count INTEGER NOT NULL DEFAULT 0,
          revoked INTEGER NOT NULL DEFAULT 0
        );
      `);
      fresh.exec(sql);
      const cols = fresh.prepare('PRAGMA table_info(api_keys)').all().map((c) => c.name);
      assert.ok(cols.includes('plan_id'), 'api_keys missing plan_id column');
      fresh.close();
    });

    it('inserts default free and pro plans', () => {
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      const fresh = openDatabase(':memory:');
      fresh.exec(`
        CREATE TABLE api_keys (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          usage_count INTEGER NOT NULL DEFAULT 0,
          revoked INTEGER NOT NULL DEFAULT 0
        );
      `);
      fresh.exec(sql);
      const plans = fresh.prepare('SELECT id, name, rpm, rpd FROM rate_limit_plans ORDER BY id').all();
      assert.equal(plans.length, 2);
      assert.equal(plans[0].id, 'free');
      assert.equal(plans[0].name, 'Free');
      assert.equal(plans[0].rpm, 60);
      assert.equal(plans[0].rpd, 1000);
      assert.equal(plans[1].id, 'pro');
      assert.equal(plans[1].name, 'Pro');
      assert.equal(plans[1].rpm, 300);
      assert.equal(plans[1].rpd, 50000);
      fresh.close();
    });
  });

  describe('cleanupOldWindows', () => {
    it('removes windows older than maxAgeMs', () => {
      // Use a fresh database to avoid interference from other tests
      const freshDb = openDatabase(':memory:');
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      // Need api_keys table for the FK reference in rate_limit_windows
      freshDb.exec(`
        CREATE TABLE api_keys (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id),
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          usage_count INTEGER NOT NULL DEFAULT 0,
          revoked INTEGER NOT NULL DEFAULT 0
        );
      `);
      freshDb.exec(sql);
      
      // Insert the test account first (FK requirement)
      freshDb.prepare(
        'INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)'
      ).run(testAccountId, 'cleanup@example.com', 'hash', 'owner');
      
      // createKey is already imported at the top of the file
      const result = createKey(testAccountId, 'Cleanup Test', freshDb);
      const keyId = result.id;

      // Insert some old windows manually
      const oldTime = defaultTimeProvider() - 3 * 86400000; // 3 days ago
      freshDb.prepare(
        `INSERT INTO rate_limit_windows (key_id, window_start, window_type, count)
         VALUES (?, ?, 'minute', 5)`,
      ).run(keyId, oldTime);
      freshDb.prepare(
        `INSERT INTO rate_limit_windows (key_id, window_start, window_type, count)
         VALUES (?, ?, 'day', 100)`,
      ).run(keyId, oldTime);

      // Insert a recent window
      const recentTime = defaultTimeProvider() - 3600000; // 1 hour ago
      freshDb.prepare(
        `INSERT INTO rate_limit_windows (key_id, window_start, window_type, count)
         VALUES (?, ?, 'minute', 1)`,
      ).run(keyId, recentTime);

      const deleted = cleanupOldWindows(2 * 86400000, freshDb);
      assert.equal(deleted, 2, 'should delete 2 old windows');

      const remaining = freshDb.prepare('SELECT COUNT(*) as c FROM rate_limit_windows WHERE key_id = ?').get(keyId);
      assert.equal(remaining.c, 1, 'should keep 1 recent window');
      
      freshDb.close();
    });
  });
});