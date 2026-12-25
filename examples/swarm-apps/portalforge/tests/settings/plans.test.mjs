import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createKey } from '../../src/auth/api-keys.mjs';
import { checkRateLimit, getPlan } from '../../src/auth/rate-limits.mjs';
import { createTestContext, call } from './helpers.mjs';

let context;
beforeEach(() => { context = createTestContext(); });
afterEach(() => { context.db.close(); });

describe('US0268 rate-plan administration', () => {
  it('owner sets free rpm=120: 120 requests succeed and the 121st fails', async () => {
    const key = createKey(context.owner.id, 'ci', context.db);
    const now = Date.UTC(2026, 0, 1, 12, 0, 0);
    const timeProvider = () => now;
    const updated = await call(context.handler, {
      method: 'POST', path: '/settings/api/plans', token: context.ownerSession.token,
      body: { id: 'free', name: 'Free', rpm: 120, rpd: 1000 },
    });
    assert.equal(updated.status, 200);
    assert.deepEqual(updated.json.plan, { id: 'free', name: 'Free', rpm: 120, rpd: 1000 });
    assert.equal(getPlan('free', context.db).rpm, 120);

    for (let request = 1; request <= 120; request++) {
      const result = checkRateLimit(key.prefix, { db: context.db, timeProvider });
      assert.equal(result.allowed, true, `request ${request} should succeed`);
    }
    const limited = checkRateLimit(key.prefix, { db: context.db, timeProvider });
    assert.equal(limited.allowed, false);
    assert.equal(limited.error, 'rate_limited');
  });

  it('adds a custom plan and lists it for subsequent requests', async () => {
    const created = await call(context.handler, {
      method: 'POST', path: '/settings/api/plans', token: context.ownerSession.token,
      body: { id: 'ci-custom', name: 'CI Custom', rpm: 10, rpd: 200 },
    });
    assert.equal(created.status, 200);
    const key = createKey(context.owner.id, 'custom', context.db);
    context.db.prepare('UPDATE api_keys SET plan_id = ? WHERE id = ?').run('ci-custom', key.id);
    const result = checkRateLimit(key.prefix, { db: context.db });
    assert.equal(result.allowed, true);
    assert.equal(result.planId, 'ci-custom');

    const listed = await call(context.handler, { path: '/settings/api/plans', token: context.ownerSession.token });
    assert.equal(listed.status, 200);
    assert.ok(listed.json.plans.some((plan) => plan.id === 'ci-custom' && plan.rpm === 10 && plan.rpd === 200));
  });

  it('validates limits and enforces owner-only plan edits', async () => {
    const invalid = await call(context.handler, {
      method: 'POST', path: '/settings/api/plans', token: context.ownerSession.token,
      body: { id: 'free', name: 'Free', rpm: 0, rpd: 1000 },
    });
    const forbidden = await call(context.handler, {
      method: 'POST', path: '/settings/api/plans', token: context.readerSession.token,
      body: { id: 'free', name: 'Free', rpm: 120, rpd: 1000 },
    });
    assert.equal(invalid.status, 400);
    assert.equal(forbidden.status, 403);
    assert.equal(getPlan('free', context.db).rpm, 60);
  });
});
