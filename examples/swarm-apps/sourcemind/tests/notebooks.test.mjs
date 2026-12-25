import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts } from '../src/auth/accounts.mjs';
import { createNotebookService } from '../src/notebooks/service.mjs';

describe('notebooks service', () => {
  it('supports CRUD, ownership checks, and read-only sharing', () => {
    const db = openDatabase(':memory:');
    const accounts = createAccounts(db);
    const alice = accounts.signup('alice@example.com', 'pass1234');
    const bob = accounts.signup('bob@example.com', 'pass1234');
    const notebooks = createNotebookService(db);

    const nb = notebooks.create({ ownerId: alice.id, title: 'Climate Research', description: 'Notes on solar' });
    assert.equal(nb.title, 'Climate Research');
    assert.equal(nb.isShared, false);
    assert.equal(nb.shareToken, null);

    assert.equal(notebooks.listForOwner(alice.id).length, 1);
    assert.equal(notebooks.listForOwner(bob.id).length, 0);

    assert.throws(() => notebooks.getOwned(nb.id, bob.id), /forbidden/);

    const shared = notebooks.setSharing({ notebookId: nb.id, ownerId: alice.id, enabled: true });
    assert.equal(shared.isShared, true);
    assert.ok(shared.shareToken.length >= 16);

    const fetchedShared = notebooks.getSharedByToken(shared.shareToken);
    assert.equal(fetchedShared.id, nb.id);

    const unshared = notebooks.setSharing({ notebookId: nb.id, ownerId: alice.id, enabled: false });
    assert.equal(unshared.isShared, false);
    assert.throws(() => notebooks.getSharedByToken(shared.shareToken), /not found/);

    db.close();
  });
});
