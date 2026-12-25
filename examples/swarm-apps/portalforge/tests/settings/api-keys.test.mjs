import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkRateLimit } from '../../src/auth/rate-limits.mjs';
import { createTestContext, call } from './helpers.mjs';

let context;
beforeEach(() => { context = createTestContext(); });
afterEach(() => { context.db.close(); });

describe('US0268 API Keys administration', () => {
  it('owner sees the API Keys tab and create button on GET /settings', async () => {
    const response = await call(context.handler, { token: context.ownerSession.token });
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /^text\/html/);
    assert.match(response.body, /id="api-keys-tab"[^>]*>API Keys<\/button>/);
    assert.match(response.body, /id="create-key"[^>]*>Create API key<\/button>/);
    assert.match(response.body, /id="copy-key"[^>]*>Copy key<\/button>/);
  });

  it('rejects readers and anonymous requests', async () => {
    const reader = await call(context.handler, { token: context.readerSession.token });
    const anonymous = await call(context.handler);
    assert.equal(reader.status, 403);
    assert.equal(anonymous.status, 401);
  });

  it("owner creates key 'ci', sees its plain value once, then lists metadata only", async () => {
    const created = await call(context.handler, {
      method: 'POST', path: '/settings/api/keys', token: context.ownerSession.token, body: { name: 'ci' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.key.name, 'ci');
    assert.match(created.json.plainKey, /^pfx_[A-Za-z0-9_-]{43}$/);
    assert.equal(created.json.key.key, created.json.plainKey);

    const listed = await call(context.handler, { path: '/settings/api/keys', token: context.ownerSession.token });
    assert.equal(listed.status, 200);
    assert.equal(listed.json.keys.length, 1);
    assert.equal(listed.json.keys[0].name, 'ci');
    assert.equal(listed.json.keys[0].usage_count, 0);
    assert.equal(listed.json.keys[0].key, undefined);
    assert.equal(listed.json.keys[0].hash, undefined);
    assert.equal(listed.body.includes(created.json.plainKey), false);
  });

  it('revoked key immediately fails the rate-limit check as revoked (HTTP 403 semantics)', async () => {
    const created = await call(context.handler, {
      method: 'POST', path: '/settings/api/keys', token: context.ownerSession.token, body: { name: 'ci' },
    });
    assert.equal(checkRateLimit(created.json.key.prefix, { db: context.db }).allowed, true);
    const revoked = await call(context.handler, {
      method: 'POST', path: `/settings/api/keys/${created.json.key.id}/revoke`, token: context.ownerSession.token, body: {},
    });
    assert.equal(revoked.status, 200);
    assert.deepEqual(revoked.json, { revoked: true, id: created.json.key.id });
    const check = checkRateLimit(created.json.key.prefix, { db: context.db });
    assert.equal(check.allowed, false);
    assert.equal(check.error, 'revoked');
  });

  it('front-end uses fetch and keeps the one-time key with a copy button', async () => {
    const source = await readFile(new URL('../../public/settings/index.mjs', import.meta.url), 'utf8');
    assert.match(source, /fetch\(`\$\{API\}\$\{path\}`/);
    assert.match(source, /data\.plainKey/);
    assert.match(source, /navigator\.clipboard\.writeText/);
    assert.match(source, /\/revoke/);
  });
});
