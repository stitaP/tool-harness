// Tests for src/comments/comments.mjs (card US01012 — tests/ mirrors src/).
// Pure Node.js: uses an in-memory SQLite database, no browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  MAX_COMMENT_LENGTH,
  listComments,
  getCommentById,
  getWorkbookCommentById,
  addComment,
  updateComment,
  deleteComment,
  isWorkbookOwner,
} from '../../src/comments/comments.mjs';

function makeDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE cell_comments (
      id TEXT PRIMARY KEY,
      workbook_id TEXT NOT NULL,
      sheet_name TEXT NOT NULL,
      cell_ref TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE workbook_ownership (
      workbook_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL
    );
  `);
  return db;
}

test('addComment stores a comment and returns it', () => {
  const db = makeDb();
  const created = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'Sheet1',
    cellRef: 'A1',
    userId: 7,
    content: 'hello',
  });
  assert.equal(created.workbook_id, 'wb-1');
  assert.equal(created.sheet_name, 'Sheet1');
  assert.equal(created.cell_ref, 'A1');
  assert.equal(created.user_id, 7);
  assert.equal(created.content, 'hello');
  assert.equal(created.deleted_at, null);
  assert.ok(created.id);
});

test('addComment rejects empty content and over-long content', () => {
  const db = makeDb();
  const base = { workbookId: 'wb-1', sheetName: 'S', cellRef: 'A1', userId: 1 };
  assert.throws(() => addComment(db, { ...base, content: '' }), /content is required/);
  assert.throws(
    () => addComment(db, { ...base, content: 'x'.repeat(MAX_COMMENT_LENGTH + 1) }),
    /exceeds maximum length/,
  );
});

test('listComments returns comments for a cell, excluding soft-deleted ones', () => {
  const db = makeDb();
  const base = { workbookId: 'wb-1', sheetName: 'S', cellRef: 'A1', userId: 1 };
  const a = addComment(db, { ...base, content: 'first' });
  const b = addComment(db, { ...base, content: 'second' });
  addComment(db, { ...base, cellRef: 'B2', content: 'other cell' });

  const all = listComments(db, 'wb-1', 'S', 'A1');
  assert.equal(all.length, 2);
  assert.deepEqual(all.map((c) => c.id), [a.id, b.id]);

  deleteComment(db, b.id, 1);
  const afterDelete = listComments(db, 'wb-1', 'S', 'A1');
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, a.id);
});

test('listComments supports pagination', () => {
  const db = makeDb();
  const base = { workbookId: 'wb-1', sheetName: 'S', cellRef: 'A1', userId: 1 };
  for (let i = 0; i < 5; i++) addComment(db, { ...base, content: `c${i}` });
  const page = listComments(db, 'wb-1', 'S', 'A1', { limit: 2, offset: 1 });
  assert.equal(page.length, 2);
  assert.equal(page[0].content, 'c1');
});

test('getCommentById and getWorkbookCommentById scope lookups', () => {
  const db = makeDb();
  const created = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'S',
    cellRef: 'A1',
    userId: 1,
    content: 'x',
  });
  assert.equal(getCommentById(db, created.id).content, 'x');
  assert.equal(getWorkbookCommentById(db, 'wb-1', created.id).content, 'x');
  assert.equal(getWorkbookCommentById(db, 'other-wb', created.id), null);
  assert.equal(getCommentById(db, 'nope'), null);
});

test('updateComment allows the author and the workbook owner only', () => {
  const db = makeDb();
  const created = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'S',
    cellRef: 'A1',
    userId: 1,
    content: 'original',
  });
  const updated = updateComment(db, created.id, 'changed', 1);
  assert.equal(updated.content, 'changed');
  assert.throws(() => updateComment(db, created.id, 'nope', 2), /FORBIDDEN/);
  const asOwner = updateComment(db, created.id, 'owner edit', 2, true);
  assert.equal(asOwner.content, 'owner edit');
});

test('updateComment rejects empty content', () => {
  const db = makeDb();
  const created = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'S',
    cellRef: 'A1',
    userId: 1,
    content: 'original',
  });
  assert.throws(() => updateComment(db, created.id, '', 1), /content is required/);
});

test('deleteComment soft-deletes and is idempotent', () => {
  const db = makeDb();
  const created = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'S',
    cellRef: 'A1',
    userId: 1,
    content: 'bye',
  });
  assert.equal(deleteComment(db, created.id, 1), true);
  assert.equal(deleteComment(db, created.id, 1), false);
  assert.ok(getCommentById(db, created.id).deleted_at);

  const other = addComment(db, {
    workbookId: 'wb-1',
    sheetName: 'S',
    cellRef: 'A1',
    userId: 1,
    content: 'keep',
  });
  assert.throws(() => deleteComment(db, other.id, 2), /FORBIDDEN/);
});

test('isWorkbookOwner checks the ownership table', () => {
  const db = makeDb();
  db.exec("INSERT INTO workbook_ownership (workbook_id, user_id) VALUES ('wb-1', 42);");
  assert.equal(isWorkbookOwner(db, 'wb-1', 42), true);
  assert.equal(isWorkbookOwner(db, 'wb-1', 43), false);
  assert.equal(isWorkbookOwner(db, 'missing', 42), false);
  assert.equal(isWorkbookOwner(db, 'wb-1', null), false);
});
