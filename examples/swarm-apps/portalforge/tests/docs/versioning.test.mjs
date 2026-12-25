// US0286: Versioned docs service, routes, selector, and hash-driven sidebar.
// Check: node --test tests/docs/versioning.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { JSDOM } from 'jsdom';

import {
  createVersioning,
  createVersioningRoutes,
  ensureVersionedDocsSchema,
} from '../../src/docs/versioning.mjs';
import { createVersionSelector, versionFromHash } from '../../public/js/version-selector.mjs';
import { createSidebar } from '../../public/js/sidebar.mjs';

function seed() {
  const db = new DatabaseSync(':memory:');
  const docs = createVersioning(db);
  docs.savePage({ path: 'guides/intro.md', version: 'v1.0', title: 'Intro v1', content: 'Legacy authentication guide', updatedAt: 1 });
  docs.savePage({ path: 'guides/intro.md', version: 'v2.0', title: 'Intro v2', content: 'Modern OAuth guide', updatedAt: 2 });
  docs.savePage({ path: 'guides/old.md', version: 'v1.0', title: 'Old only', content: 'Legacy reference', updatedAt: 3 });
  return { db, docs };
}

function response() {
  return {
    status: null,
    body: null,
    writeHead(status) { this.status = status; },
    end(body) { this.body = JSON.parse(body); },
  };
}

test('two versions of guides/intro.md coexist and getVersions lists both with one latest', () => {
  const { docs } = seed();
  assert.deepEqual(docs.getVersions().map((v) => v.version), ['v1.0', 'v2.0']);
  assert.equal(docs.getVersions().filter((v) => v.isLatest).length, 1);
  assert.equal(docs.getVersions().find((v) => v.version === 'v2.0').isLatest, true);
  assert.equal(docs.getPage('guides/intro.md', 'v1.0').content, 'Legacy authentication guide');
  assert.equal(docs.getPage('guides/intro.md', 'v2.0').content, 'Modern OAuth guide');
});

test('tree and search are scoped to the requested version', () => {
  const { docs } = seed();
  const v1 = docs.getTree('v1.0');
  const v2 = docs.getTree('v2.0');
  assert.deepEqual(v1[0].children.map((p) => p.path).sort(), ['guides/intro.md', 'guides/old.md']);
  assert.deepEqual(v2[0].children.map((p) => p.path), ['guides/intro.md']);
  const results = docs.search('legacy', 'v1.0');
  assert.ok(results.length > 0);
  assert.ok(results.every((r) => r.version === 'v1.0'));
  assert.deepEqual(docs.search('legacy', 'v2.0'), []);
});

test('schema setup backfills an empty legacy version to latest', () => {
  const db = new DatabaseSync(':memory:');
  ensureVersionedDocsSchema(db);
  db.prepare("INSERT INTO docs (path, version, content) VALUES ('a.md', '', 'old')").run();
  db.prepare("INSERT INTO docs_fts (path, version, title, content) VALUES ('a.md', '', 'A', 'old')").run();
  ensureVersionedDocsSchema(db);
  assert.equal(db.prepare('SELECT version FROM docs').get().version, 'latest');
  assert.equal(db.prepare('SELECT version FROM docs_fts').get().version, 'latest');
});

test('API routes expose versions, versioned trees, pages, and scoped search', async () => {
  const { db } = seed();
  const handler = createVersioningRoutes({ db });
  const cases = [
    ['/api/docs/versions', (body) => assert.deepEqual(body.map((v) => v.version), ['v1.0', 'v2.0'])],
    ['/api/docs/tree?version=v1.0', (body) => assert.equal(body.tree[0].children.length, 2)],
    ['/api/docs/search?q=legacy&version=v1.0', (body) => assert.ok(body.results.every((r) => r.version === 'v1.0'))],
    ['/api/docs/page?path=guides%2Fintro.md&version=v2.0', (body) => assert.equal(body.content, 'Modern OAuth guide')],
  ];
  for (const [url, verify] of cases) {
    const res = response();
    await handler({ url, method: 'GET', headers: {} }, res);
    assert.equal(res.status, 200, url);
    verify(res.body);
  }
});

function browserFixture() {
  const dom = new JSDOM('<!doctype html><aside id="host"></aside>', {
    url: 'https://docs.test/#version=v2.0',
    pretendToBeVisual: true,
  });
  const host = dom.window.document.getElementById('host');
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (url === '/api/docs/versions') {
      return { ok: true, status: 200, json: async () => [
        { version: 'v1.0', label: 'v1.0', isLatest: false },
        { version: 'v2.0', label: 'v2.0', isLatest: true },
      ] };
    }
    const parsed = new URL(url, 'https://docs.test');
    const version = parsed.searchParams.get('version');
    if (parsed.pathname === '/api/docs/tree') {
      const paths = version === 'v1.0' ? ['guides/intro.md', 'guides/old.md'] : ['guides/intro.md'];
      return { ok: true, status: 200, json: async () => ({ tree: [{ name: 'guides', path: null, children: paths.map((path) => ({ name: path, path, children: [] })) }] }) };
    }
    if (parsed.pathname === '/api/docs/search') {
      return { ok: true, status: 200, json: async () => ({ results: [{ path: 'guides/intro.md', version, title: `Intro ${version}`, snippet: 'guide' }] }) };
    }
    throw new Error(`unexpected URL ${url}`);
  };
  return { dom, host, calls, fetchImpl };
}

test('selector loads both versions and changing it persists the version in the URL hash', async () => {
  const { dom, host, fetchImpl } = browserFixture();
  const selector = createVersionSelector(host, { fetchImpl, window: dom.window });
  await selector.load();
  assert.deepEqual([...selector.select.options].map((o) => o.value), ['v1.0', 'v2.0']);
  assert.equal(selector.select.value, 'v2.0');
  selector.select.value = 'v1.0';
  selector.select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(dom.window.location.hash, '#version=v1.0');
  assert.equal(versionFromHash(dom.window.location.hash), 'v1.0');
  assert.equal(selector.select.value, 'v1.0', 'selection survives a reload through the hash');
});

test('hashchange reloads sidebar tree and search for v1.0 and reloads page content', async () => {
  const { dom, host, calls, fetchImpl } = browserFixture();
  const loadedPages = [];
  const sidebar = createSidebar(host, {
    fetchImpl,
    window: dom.window,
    version: versionFromHash(dom.window.location.hash),
    onPageLoad: async (path, version) => loadedPages.push({ path, version, content: version === 'v1.0' ? 'Legacy authentication guide' : 'Modern OAuth guide' }),
  });
  sidebar.activePath = 'guides/intro.md';
  await sidebar.loadTree();
  sidebar.searchInput.value = 'guide';
  await sidebar.search('guide');
  dom.window.location.hash = '#version=v1.0';
  await new Promise((resolve) => setTimeout(resolve, 20));
  await sidebar._reloadPromise;
  assert.equal(sidebar.version, 'v1.0');
  assert.deepEqual([...sidebar.treeHost.querySelectorAll('a.docs-page')].map((a) => a.dataset.path).sort(), ['guides/intro.md', 'guides/old.md']);
  assert.ok(calls.filter((u) => u.startsWith('/api/docs/tree')).at(-1).includes('version=v1.0'));
  assert.ok(calls.filter((u) => u.startsWith('/api/docs/search')).at(-1).includes('version=v1.0'));
  assert.deepEqual(loadedPages, [{ path: 'guides/intro.md', version: 'v1.0', content: 'Legacy authentication guide' }]);
  sidebar.destroy();
});
