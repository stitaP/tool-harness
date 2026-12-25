import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts, hashPassword, verifyPassword } from '../src/auth/accounts.mjs';

describe('accounts & sessions', () => {
  it('hashes and verifies passwords with scrypt', () => {
    const stored = hashPassword('correct-horse');
    assert.equal(verifyPassword('correct-horse', stored), true);
    assert.equal(verifyPassword('wrong-horse', stored), false);
  });

  it('signs up owner then members, creates and resolves sessions, and logs out', () => {
    const db = openDatabase(':memory:');
    const accounts = createAccounts(db);

    const first = accounts.signup('alice@example.com', 'secret123', 'Alice');
    assert.equal(first.role, 'owner');
    assert.equal(first.displayName, 'Alice');

    const second = accounts.signup('bob@example.com', 'secret123');
    assert.equal(second.role, 'member');

    assert.throws(() => accounts.signup('alice@example.com', 'secret123'), /already registered/);
    assert.equal(accounts.login('alice@example.com', 'bad'), null);

    const logged = accounts.login('ALICE@example.com', 'secret123');
    assert.equal(logged.id, first.id);

    const { token } = accounts.createSession(first.id);
    assert.equal(accounts.getSession(token).email, 'alice@example.com');
    assert.equal(accounts.logout(token), true);
    assert.equal(accounts.getSession(token), null);

    db.close();
  });
});
