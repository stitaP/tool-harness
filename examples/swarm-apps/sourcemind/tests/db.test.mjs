import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';

describe('database', () => {
  it('opens an in-memory database, applies schema, and enforces foreign keys', () => {
    const db = openDatabase(':memory:');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'virtual table') ORDER BY name")
      .all()
      .map((r) => r.name);

    for (const expected of [
      'accounts',
      'audio_overviews',
      'chat_messages',
      'chunks',
      'chunks_fts',
      'migrations',
      'notebooks',
      'notes',
      'sessions',
      'sources',
    ]) {
      assert.ok(tables.includes(expected), `missing table ${expected}`);
    }

    assert.throws(() => {
      db.prepare('INSERT INTO notebooks (id, owner_id, title) VALUES (?, ?, ?)').run('nb1', 'missing-owner', 'Test');
    });
    db.close();
  });
});
