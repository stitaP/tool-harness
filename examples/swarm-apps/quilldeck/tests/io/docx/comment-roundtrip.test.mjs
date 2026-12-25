// US0397: .docx comments round-trip integration test.
//
// Adds comments to a document, exports it to .docx, reads the package back
// and checks that the threads, their replies, authors, timestamps, resolved
// flag and ranges all survive.

import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { Document, Paragraph, Run } from '../../../src/document/model.ts';
import { CommentsManager } from '../../../src/editor/comments/CommentsManager.mjs';
import { exportDocxWithComments } from '../../../src/io/docx/export.mjs';
import { importDocxWithComments } from '../../../src/io/docx/import.mjs';

function makeDocument() {
  return new Document([
    new Paragraph([new Run('Hello world')]),
    new Paragraph([new Run('Second paragraph')]),
    new Paragraph([new Run('Third paragraph')]),
  ]);
}

async function packageOf(buffer) {
  return JSZip.loadAsync(buffer);
}

async function partText(zip, path) {
  const file = zip.file(path);
  assert.ok(file, `expected ${path} in the package`);
  return file.async('text');
}

test('single comment at a paragraph writes range markers and a w:comment', async () => {
  const document = makeDocument();
  const manager = new CommentsManager({ documentId: 'doc-1' });
  const thread = manager.addThread(
    { start: 0, end: 11 },
    'user-1',
    'Ada Lovelace',
    'Please reword this.',
  );

  const buffer = await exportDocxWithComments(document, manager.listThreads());
  const zip = await packageOf(buffer);

  const commentsXml = await partText(zip, 'word/comments.xml');
  assert.match(commentsXml, /<w:comment\b/);
  assert.match(commentsXml, /w:id="0"/);
  assert.match(commentsXml, /w:author="Ada Lovelace"/);
  assert.match(commentsXml, /w:initials="AL"/);
  assert.match(commentsXml, /w:date="\d{4}-\d{2}-\d{2}T/);
  assert.match(commentsXml, /Please reword this\./);

  const documentXml = await partText(zip, 'word/document.xml');
  assert.match(documentXml, /<w:commentRangeStart w:id="0"\/>/);
  assert.match(documentXml, /<w:commentRangeEnd w:id="0"\/>/);
  assert.match(documentXml, /<w:commentReference w:id="0"\/>/);
  assert.ok(
    documentXml.indexOf('commentRangeStart') <
      documentXml.indexOf('commentRangeEnd'),
    'the range start must come before the range end',
  );

  const { comments } = await importDocxWithComments(buffer, {
    documentId: 'doc-1',
  });
  const restored = comments.listThreads();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].authorName, 'Ada Lovelace');
  assert.equal(restored[0].authorId, 'user-1');
  assert.equal(restored[0].rangeStart, 0);
  assert.equal(restored[0].rangeEnd, 11);
  assert.equal(restored[0].replies.length, 1);
  assert.equal(restored[0].replies[0].text, 'Please reword this.');
  assert.equal(restored[0].resolved, false);
  assert.ok(restored[0].createdAt instanceof Date);
  assert.equal(restored[0].createdAt.toISOString(), thread.createdAt.toISOString());
});

test('a thread with three replies keeps every reply', async () => {
  const document = makeDocument();
  const manager = new CommentsManager({ documentId: 'doc-2' });
  const thread = manager.addThread(
    { start: 12, end: 28 },
    'user-1',
    'Grace Hopper',
    'First note.',
  );
  thread.addReply('user-2', 'Alan Turing', 'Second note.');
  thread.addReply('user-3', 'Katherine Johnson', 'Third note.');

  const buffer = await exportDocxWithComments(document, manager.listThreads());
  const zip = await packageOf(buffer);
  const commentsXml = await partText(zip, 'word/comments.xml');

  assert.equal((commentsXml.match(/<w:comment\b/g) ?? []).length, 1);
  assert.equal((commentsXml.match(/<w:p\b/g) ?? []).length, 3);
  assert.match(commentsXml, /First note\./);
  assert.match(commentsXml, /Second note\./);
  assert.match(commentsXml, /Third note\./);

  const { comments } = await importDocxWithComments(buffer, {
    documentId: 'doc-2',
  });
  const restored = comments.listThreads();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].replies.length, 3);
  assert.deepEqual(
    restored[0].replies.map((reply) => reply.text),
    ['First note.', 'Second note.', 'Third note.'],
  );
  assert.deepEqual(
    restored[0].replies.map((reply) => reply.authorName),
    ['Grace Hopper', 'Alan Turing', 'Katherine Johnson'],
  );
  assert.deepEqual(
    restored[0].replies.map((reply) => reply.authorId),
    ['user-1', 'user-2', 'user-3'],
  );
});

test('a resolved thread is marked done and comes back resolved', async () => {
  const document = makeDocument();
  const manager = new CommentsManager({ documentId: 'doc-3' });
  const thread = manager.addThread(
    { start: 0, end: 5 },
    'user-1',
    'Ada Lovelace',
    'Fixed already.',
  );
  manager.resolveThread(thread.id);

  const buffer = await exportDocxWithComments(document, manager.listThreads());
  const zip = await packageOf(buffer);
  const commentsXml = await partText(zip, 'word/comments.xml');
  assert.match(commentsXml, /w:done="1"/);

  const { comments } = await importDocxWithComments(buffer, {
    documentId: 'doc-3',
  });
  const restored = comments.listThreads();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].resolved, true);
});

test('two overlapping comments keep distinct ids and ranges', async () => {
  const document = makeDocument();
  const manager = new CommentsManager({ documentId: 'doc-4' });
  const first = manager.addThread(
    { start: 0, end: 11 },
    'user-1',
    'Ada Lovelace',
    'Outer note.',
  );
  const second = manager.addThread(
    { start: 6, end: 11 },
    'user-2',
    'Grace Hopper',
    'Inner note.',
  );
  assert.notEqual(first.id, second.id);

  const buffer = await exportDocxWithComments(document, manager.listThreads());
  const zip = await packageOf(buffer);
  const documentXml = await partText(zip, 'word/document.xml');
  assert.match(documentXml, /<w:commentRangeStart w:id="0"\/>/);
  assert.match(documentXml, /<w:commentRangeEnd w:id="0"\/>/);
  assert.match(documentXml, /<w:commentRangeStart w:id="1"\/>/);
  assert.match(documentXml, /<w:commentRangeEnd w:id="1"\/>/);

  const commentsXml = await partText(zip, 'word/comments.xml');
  assert.equal((commentsXml.match(/<w:comment\b/g) ?? []).length, 2);

  const { comments } = await importDocxWithComments(buffer, {
    documentId: 'doc-4',
  });
  const restored = comments.listThreads();
  assert.equal(restored.length, 2);
  const ranges = restored
    .map((t) => [t.rangeStart, t.rangeEnd])
    .sort((a, b) => a[0] - b[0]);
  assert.deepEqual(ranges, [
    [0, 11],
    [6, 11],
  ]);
  const texts = restored.map((t) => t.replies[0].text).sort();
  assert.deepEqual(texts, ['Inner note.', 'Outer note.']);
});

test('a document without comments exports no comments part', async () => {
  const document = makeDocument();
  const buffer = await exportDocxWithComments(document, []);
  const zip = await packageOf(buffer);
  assert.equal(zip.file('word/comments.xml'), null);

  const { comments } = await importDocxWithComments(buffer);
  assert.equal(comments.listThreads().length, 0);
});
