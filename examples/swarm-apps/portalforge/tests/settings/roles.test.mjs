import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { requireRole } from '../../src/auth/roles.mjs';
import { createTestContext, call } from './helpers.mjs';

let context;
beforeEach(() => { context = createTestContext(); });
afterEach(() => { context.db.close(); });

function catalogPost(sessionAccount) {
  // The catalog write guard is the same role guard used by suite write routes.
  const req = { method: 'POST', url: '/api/catalog', account: sessionAccount };
  requireRole(['owner', 'writer'])(req, {}, () => {});
  return { status: 201 };
}

describe('US0268 account role administration', () => {
  it('owner lists accounts and changes reader to writer with immediate session effect', async () => {
    const listed = await call(context.handler, { path: '/settings/api/accounts', token: context.ownerSession.token });
    assert.equal(listed.status, 200);
    const reader = listed.json.accounts.find((account) => account.id === context.reader.id);
    assert.equal(reader.role, 'reader');
    assert.throws(() => catalogPost(context.store.getSession(context.readerSession.token)), (error) => error.status === 403);

    const changed = await call(context.handler, {
      method: 'POST', path: `/settings/api/accounts/${reader.id}/role`, token: context.ownerSession.token, body: { role: 'writer' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.account.role, 'writer');

    // No new login/session: getSession reads the updated account on the next request.
    const sessionAccount = context.store.getSession(context.readerSession.token);
    assert.equal(sessionAccount.role, 'writer');
    assert.equal(catalogPost(sessionAccount).status, 201);
  });

  it('rejects invalid roles and non-owner role changes', async () => {
    const invalid = await call(context.handler, {
      method: 'POST', path: `/settings/api/accounts/${context.reader.id}/role`, token: context.ownerSession.token, body: { role: 'admin' },
    });
    const forbidden = await call(context.handler, {
      method: 'POST', path: `/settings/api/accounts/${context.reader.id}/role`, token: context.readerSession.token, body: { role: 'writer' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(forbidden.status, 403);
    assert.equal(context.store.getSession(context.readerSession.token).role, 'reader');
  });

  it('prevents the owner from locking themselves out', async () => {
    const response = await call(context.handler, {
      method: 'POST', path: `/settings/api/accounts/${context.owner.id}/role`, token: context.ownerSession.token, body: { role: 'reader' },
    });
    assert.equal(response.status, 400);
    assert.equal(context.store.getSession(context.ownerSession.token).role, 'owner');
  });
});
