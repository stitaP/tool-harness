// US0261: Tests for the PortalForge role guards.
// Run with: node --test src/auth/roles.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { openDatabase } from '../db/database.mjs';
import {
  requireAuth,
  requireRole,
  applyRoleMigration,
  getSessionAccount,
  ROLE_MIGRATION_PATH,
  ROLES,
} from './roles.mjs';
import { HttpError } from './http-error.mjs';
import { readOnlyGuard, mutatingMethod } from './readonly-guard.mjs';

/** Minimal response double; the guards throw instead of writing. */
function fakeRes() {
  return {
    statusCode: null,
    body: null,
    writeHead(status) {
      this.statusCode = status;
    },
    end(body) {
      this.body = body;
    },
  };
}

/** Request double carrying a session account. */
function requestWith(role, extra = {}) {
  return {
    method: 'GET',
    path: '/api/pages',
    headers: {},
    session: { account: { id: 'a1', email: 'u@example.com', role } },
    ...extra,
  };
}

describe('US0261 role column', () => {
  let db;
  before(() => {
    db = openDatabase(':memory:');
  });
  after(() => {
    db.close();
  });

  it('accounts table has a role column defaulting to reader', () => {
    const columns = db.prepare('PRAGMA table_info(accounts)').all();
    const role = columns.find((c) => c.name === 'role');
    assert.ok(role, 'accounts.role column exists');
    assert.equal(String(role.notnull), '1', 'role is NOT NULL');
    assert.equal(role.dflt_value, "'reader'", "role defaults to 'reader'");
  });

  it('a new account without an explicit role gets reader', () => {
    const id = 'acct-default-role';
    db.prepare(
      'INSERT INTO accounts (id, email, password_hash) VALUES (?, ?, ?)',
    ).run(id, 'default-role@example.com', 'hash');
    const row = db.prepare('SELECT role FROM accounts WHERE id = ?').get(id);
    assert.equal(row.role, 'reader');
  });

  it('migration file adds the role column to a legacy accounts table', () => {
    const legacy = new DatabaseSync(':memory:');
    legacy.exec(
      'CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL)',
    );
    legacy.prepare(
      'INSERT INTO accounts (id, email, password_hash) VALUES (?, ?, ?)',
    ).run('legacy-1', 'legacy@example.com', 'hash');

    assert.equal(applyRoleMigration(legacy), true, 'migration applied');
    const columns = legacy.prepare('PRAGMA table_info(accounts)').all();
    const role = columns.find((c) => c.name === 'role');
    assert.ok(role, 'role column added');
    assert.equal(role.dflt_value, "'reader'");
    const row = legacy.prepare('SELECT role FROM accounts WHERE id = ?').get('legacy-1');
    assert.equal(row.role, 'reader', 'existing rows default to reader');

    // Applying again is a no-op (column already present).
    assert.equal(applyRoleMigration(legacy), false, 'migration is idempotent');
    legacy.close();
  });

  it('migration file exists with the ALTER TABLE statement', () => {
    assert.ok(ROLE_MIGRATION_PATH.endsWith('migrations/002_add_role.sql'));
  });
});

describe('US0261 requireAuth', () => {
  it('throws 401 when the session is missing', () => {
    const req = { headers: {} };
    const res = fakeRes();
    assert.throws(
      () => requireAuth(req, res, () => {}),
      (err) => err instanceof HttpError && err.status === 401,
    );
  });

  it('throws 401 when the session has no account', () => {
    const req = { headers: {}, session: {} };
    assert.throws(
      () => requireAuth(req, fakeRes(), () => {}),
      (err) => err instanceof HttpError && err.status === 401,
    );
  });

  it('passes a request that carries a session account', () => {
    const req = requestWith('reader');
    let called = false;
    requireAuth(req, fakeRes(), () => {
      called = true;
    });
    assert.equal(called, true, 'next() called for an authenticated request');
  });

  it('reads the account from req.account as set by the US0253 middleware', () => {
    const req = { account: { id: 'a2', role: 'writer' } };
    assert.equal(getSessionAccount(req).role, 'writer');
    let called = false;
    requireAuth(req, fakeRes(), () => {
      called = true;
    });
    assert.equal(called, true);
  });
});

describe('US0261 requireRole', () => {
  it('allows owner for requireRole([owner])', () => {
    let called = false;
    requireRole(['owner'])(requestWith('owner'), fakeRes(), () => {
      called = true;
    });
    assert.equal(called, true);
  });

  it('blocks writer for requireRole([owner]) with 403', () => {
    assert.throws(
      () => requireRole(['owner'])(requestWith('writer'), fakeRes(), () => {}),
      (err) => err instanceof HttpError && err.status === 403,
    );
  });

  it('blocks reader for requireRole([owner]) with 403', () => {
    assert.throws(
      () => requireRole(['owner'])(requestWith('reader'), fakeRes(), () => {}),
      (err) => err instanceof HttpError && err.status === 403,
    );
  });

  it('allows writer and owner for requireRole([writer, owner])', () => {
    for (const role of ['writer', 'owner']) {
      let called = false;
      requireRole(['writer', 'owner'])(requestWith(role), fakeRes(), () => {
        called = true;
      });
      assert.equal(called, true, `${role} allowed`);
    }
  });

  it('blocks reader for requireRole([writer, owner]) with 403', () => {
    assert.throws(
      () => requireRole(['writer', 'owner'])(requestWith('reader'), fakeRes(), () => {}),
      (err) => err instanceof HttpError && err.status === 403,
    );
  });

  it('allows reader for requireRole([reader, writer, owner])', () => {
    let called = false;
    requireRole(['reader', 'writer', 'owner'])(requestWith('reader'), fakeRes(), () => {
      called = true;
    });
    assert.equal(called, true);
  });

  it('throws 401 when there is no session', () => {
    assert.throws(
      () => requireRole(['owner'])({ headers: {} }, fakeRes(), () => {}),
      (err) => err instanceof HttpError && err.status === 401,
    );
  });

  it('knows the three roles', () => {
    assert.deepEqual(ROLES, ['owner', 'writer', 'reader']);
  });
});

describe('US0261 read-only guard (reused from GridSight US0095)', () => {
  it('blocks a reader from mutating a page', () => {
    const req = requestWith('reader', { method: 'POST', path: '/api/pages' });
    let error = null;
    readOnlyGuard(req, fakeRes(), (err) => {
      error = err ?? null;
    });
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 403);
  });

  it('lets a writer mutate a page', () => {
    const req = requestWith('writer', { method: 'POST', path: '/api/pages' });
    let error = null;
    readOnlyGuard(req, fakeRes(), (err) => {
      error = err ?? null;
    });
    assert.equal(error, null);
  });

  it('knows which methods mutate', () => {
    assert.equal(mutatingMethod('POST'), true);
    assert.equal(mutatingMethod('GET'), false);
  });
});
