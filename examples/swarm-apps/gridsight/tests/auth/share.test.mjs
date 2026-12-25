import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  createShareToken,
  hashToken,
  createShareRecord,
  verifyShareToken,
  revokeShare,
  isShareValid,
} from '../../src/auth/share.mjs';

function makeDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE workbook_shares (
    id TEXT PRIMARY KEY,
    workbook_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT (datetime('now')),
    expires_at TEXT,
    revoked_at TEXT
  )`);
  return db;
}

test('share tokens create, verify, and revoke cleanly', () => {
  const db = makeDb();
  const { token, tokenHash } = createShareToken();
  assert.equal(hashToken(token), tokenHash);
  const id = createShareRecord('wb-1', tokenHash, null, db);
  const found = verifyShareToken(token, db);
  assert.equal(found.workbookId, 'wb-1');
  assert.equal(isShareValid(found), true);
  assert.equal(revokeShare(id, db), true);
  assert.equal(verifyShareToken(token, db), null);
});
