// US0285: Unit tests for the docs FTS5 search index and folder-tree builder.
// Check: node --test tests/docs/search-index.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  ensureDocsSchema,
  syncFts,
  removeFromFts,
  searchDocs,
  buildDocsTree,
  buildFtsQuery,
} from '../../src/docs/search-index.mjs';

function setupDb() {
  const db = new DatabaseSync(':memory:');
  ensureDocsSchema(db);
  return db;
}

function seedDocs(db) {
  const insert = db.prepare(
    'INSERT INTO docs (path, version, title, content, frontMatter, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const docs = [
    ['guides/intro.md', '1.0', 'Intro', 'Introduction to the intro guide and setup.', '{}', 1],
    ['guides/advanced.md', '1.0', 'Advanced', 'Advanced authentication and tokens.', '{}', 2],
    ['api/ref.md', '1.0', 'API Reference', 'Every endpoint, including authentication headers.', '{}', 3],
    ['guides/intro.md', '2.0', 'Intro v2', 'Intro for version two.', '{}', 4],
  ];
  for (const row of docs) {
    insert.run(...row);
    syncFts(db, { path: row[0], version: row[1], title: row[2], content: row[3] });
  }
}

test('ensureDocsSchema creates the docs table and docs_fts FTS5 table', () => {
  const db = setupDb();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type IN ('table') ORDER BY name")
    .all()
    .map((r) => r.name);
  assert.ok(tables.includes('docs'));
  assert.ok(tables.includes('docs_fts'));
  // Idempotent: applying twice must not throw.
  assert.doesNotThrow(() => ensureDocsSchema(db));
});

test('tree: guides/ folder holds two pages, api/ folder holds one (version 1.0)', () => {
  const db = setupDb();
  seedDocs(db);
  const tree = buildDocsTree(db, '1.0');
  const guides = tree.find((n) => n.name === 'guides');
  const api = tree.find((n) => n.name === 'api');
  assert.ok(guides, 'guides folder exists');
  assert.ok(api, 'api folder exists');
  assert.deepEqual(
    guides.children.map((c) => c.path).sort(),
    ['guides/advanced.md', 'guides/intro.md'],
  );
  assert.deepEqual(api.children.map((c) => c.path), ['api/ref.md']);
  // Pages are leaves with a path; folders have children and no path.
  assert.equal(guides.path, null);
  assert.equal(guides.children[0].children.length, 0);
});

test('tree: version filter excludes other versions', () => {
  const db = setupDb();
  seedDocs(db);
  const v2 = buildDocsTree(db, '2.0');
  assert.deepEqual(
    v2.flatMap((n) => [n, ...n.children]).map((n) => n.path).filter(Boolean),
    ['guides/intro.md'],
  );
});

test("search 'intro' returns guides/intro.md with a snippet containing 'intro'", () => {
  const db = setupDb();
  seedDocs(db);
  const results = searchDocs(db, 'intro', { version: '1.0' });
  assert.ok(results.length >= 1, 'at least one result');
  const hit = results.find((r) => r.path === 'guides/intro.md');
  assert.ok(hit, 'guides/intro.md is among the results');
  assert.match(hit.snippet, /intro/i);
  assert.match(hit.snippet, /<mark>/, 'snippet uses highlight markers');
  assert.equal(typeof hit.rank, 'number');
});

test("search 'authentication' finds pages containing the word, ranked with snippets", () => {
  const db = setupDb();
  seedDocs(db);
  const results = searchDocs(db, 'authentication', { version: '1.0' });
  const paths = results.map((r) => r.path);
  assert.ok(paths.includes('guides/advanced.md'));
  assert.ok(paths.includes('api/ref.md'));
  for (const r of results) {
    assert.match(r.snippet, /<mark>authentication<\/mark>/i);
  }
  // bm25 rank ascending: best (most negative) first.
  for (let i = 1; i < results.length; i++) {
    assert.ok(results[i - 1].rank <= results[i].rank, 'results sorted by rank');
  }
});

test('search respects the version filter', () => {
  const db = setupDb();
  seedDocs(db);
  const results = searchDocs(db, 'intro', { version: '2.0' });
  assert.ok(results.every((r) => r.version === '2.0'));
  assert.ok(results.some((r) => r.path === 'guides/intro.md'));
});

test('syncFts updates the index on page save (re-save changes searchable content)', () => {
  const db = setupDb();
  seedDocs(db);
  // Page save: content changes, syncFts re-indexes.
  db.prepare('UPDATE docs SET content = ?, updatedAt = ? WHERE path = ? AND version = ?').run(
    'Now about webhooks and retries.',
    5,
    'guides/intro.md',
    '1.0',
  );
  const row = db
    .prepare('SELECT title, content FROM docs WHERE path = ? AND version = ?')
    .get('guides/intro.md', '1.0');
  syncFts(db, { path: 'guides/intro.md', version: '1.0', title: row.title, content: row.content });

  const oldResults = searchDocs(db, 'setup', { version: '1.0' });
  assert.ok(!oldResults.some((r) => r.path === 'guides/intro.md'), 'old content no longer matches');
  const newResults = searchDocs(db, 'webhooks', { version: '1.0' });
  assert.ok(newResults.some((r) => r.path === 'guides/intro.md'), 'new content matches');
  // No duplicate FTS rows after re-save.
  const count = db
    .prepare("SELECT count(*) AS c FROM docs_fts WHERE path = 'guides/intro.md' AND version = '1.0'")
    .get().c;
  assert.equal(count, 1);
});

test('removeFromFts drops a page from search results', () => {
  const db = setupDb();
  seedDocs(db);
  removeFromFts(db, 'api/ref.md', '1.0');
  const results = searchDocs(db, 'authentication', { version: '1.0' });
  assert.ok(!results.some((r) => r.path === 'api/ref.md'));
});

test('buildFtsQuery quotes tokens and keeps prefix wildcards', () => {
  assert.equal(buildFtsQuery('intro'), '"intro"');
  assert.equal(buildFtsQuery('auth token'), '"auth" "token"');
  assert.equal(buildFtsQuery('web*'), '"web"*');
  assert.equal(buildFtsQuery(''), '');
  assert.equal(buildFtsQuery('   '), '');
});

test('search with an empty or punctuation-only query returns no results', () => {
  const db = setupDb();
  seedDocs(db);
  assert.deepEqual(searchDocs(db, ''), []);
  assert.deepEqual(searchDocs(db, '   '), []);
});
