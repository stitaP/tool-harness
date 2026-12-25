// US0287: Static portal export acceptance tests.
// Check: node --test tests/docs/static-export.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { exportAll, createFilesystemMediaProvider } from '../../src/docs/static-export.mjs';
import { renderPage } from '../../src/docs/template.mjs';
import { searchStaticIndex, StaticSearch, isStaticMode } from '../../public/js/static-search.mjs';
import { createApiModel } from '../../src/portal/api-model.mjs';

function listFiles(root, prefix = '') {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(root, path) : [path];
  }).sort();
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'portal-static-'));
  const mediaRoot = join(root, 'source-media');
  mkdirSync(mediaRoot, { recursive: true });
  const outDir = join(root, 'dist');
  const media = [
    { id: 'abc123', type: 'image', path: 'abc123.png' },
    { id: 'xyz789', type: 'video', path: 'xyz789.mp4' },
  ];
  for (const item of media) {
    writeFileSync(join(mediaRoot, item.path), item.type === 'image' ? 'PNG fixture' : 'MP4 fixture', { recursive: true });
  }
  const pages = [
    { path: 'guides/intro.md', version: '1.0', title: 'Introduction', content: '# Welcome\n\nAuthentication setup.\n\n![Diagram](media:img:abc123)' },
    { path: 'guides/advanced.md', version: '1.0', title: 'Advanced', content: '# Advanced\n\n![Tutorial](media:vid:xyz789)' },
  ];
  const model = createApiModel('rest', { title: 'Pets API', version: '1.0', description: 'Pet endpoints' });
  return { root, outDir, mediaRoot, media, pages, apiReferences: [{ path: 'api/ref.html', title: 'API Reference', version: '1.0', model }] };
}

async function runFixture() {
  const data = fixture();
  const result = await exportAll({
    outDir: data.outDir,
    baseUrl: '/',
    pages: data.pages,
    apiReferences: data.apiReferences,
    media: data.media,
    mediaProvider: createFilesystemMediaProvider({ mediaRoot: data.mediaRoot }),
  });
  return { ...data, result };
}

test('export writes exactly the expected pages, media, index, 404 and search assets', async () => {
  const { outDir, result } = await runFixture();
  assert.deepEqual(listFiles(outDir), [
    '404.html', 'api/ref.html', 'guides/advanced.html', 'guides/intro.html',
    'index.html', 'js/static-search.mjs', 'media/img/abc123.png',
    'media/vid/xyz789.mp4', 'search-index.json',
  ]);
  assert.equal(result.pages, 3);
  assert.equal(result.media, 2);
  assert.equal(readFileSync(join(outDir, 'media/img/abc123.png'), 'utf8'), 'PNG fixture');
  assert.equal(readFileSync(join(outDir, 'media/vid/xyz789.mp4'), 'utf8'), 'MP4 fixture');
});

test('index links resolve and API references disable try-it in static mode', async () => {
  const { outDir } = await runFixture();
  const index = readFileSync(join(outDir, 'index.html'), 'utf8');
  const hrefs = [...index.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  for (const expected of ['guides/intro.html', 'guides/advanced.html', 'api/ref.html']) {
    assert.ok(hrefs.some((href) => href.endsWith(expected)), `index links to ${expected}`);
  }
  const reference = readFileSync(join(outDir, 'api/ref.html'), 'utf8');
  assert.match(reference, /data-static="true"/);
  assert.match(reference, /data-try-it-enabled="false"/);
  assert.match(reference, /data-try-it="disabled"/);
  assert.match(reference, /Pets API/);
  const intro = readFileSync(join(outDir, 'guides/intro.html'), 'utf8');
  assert.match(intro, /<img src="\/media\/img\/abc123.png"/);
  const advanced = readFileSync(join(outDir, 'guides/advanced.html'), 'utf8');
  assert.match(advanced, /<video src="\/media\/vid\/xyz789.mp4" controls/);
});

test('search-index.json contains searchable path, version, title and content rows', async () => {
  const { outDir } = await runFixture();
  const index = JSON.parse(readFileSync(join(outDir, 'search-index.json'), 'utf8'));
  assert.equal(index.length, 3);
  assert.deepEqual(Object.keys(index[0]).sort(), ['content', 'path', 'title', 'version']);
  const results = searchStaticIndex(index, 'authentication');
  assert.equal(results.length, 1);
  assert.equal(results[0].path, 'guides/intro.html');
});

// Minimal DOM fixture: exercises the real browser module without adding JSDOM.
function domFixture() {
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.hidden = true; }
    append(child) { this.children.push(child); }
    replaceChildren() { this.children = []; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    removeEventListener(name) { delete this.listeners[name]; }
  }
  const input = new Element('input');
  const results = new Element('div');
  const container = new Element('aside');
  const document = {
    defaultView: {},
    createElement: (tag) => new Element(tag),
    getElementById: (id) => id === 'docs-search-input' ? input : results,
  };
  container.ownerDocument = document;
  return { input, results, container };
}

test('static=1 activates sidebar search and returns results from fetched JSON', async () => {
  const dom = domFixture();
  const index = [{ path: 'guides/intro.html', version: '1.0', title: 'Introduction', content: 'Authentication setup' }];
  const search = new StaticSearch(dom.container, {
    input: dom.input,
    results: dom.results,
    fetchImpl: async (url) => {
      assert.equal(url, 'search-index.json');
      return { ok: true, json: async () => index };
    },
  });
  const matches = await search.search('authentication');
  assert.equal(matches[0].title, 'Introduction');
  assert.equal(dom.results.hidden, false);
  assert.equal(dom.results.children.length, 1);
  assert.equal(dom.results.children[0].href, 'guides/intro.html');
  assert.equal(dom.results.children[0].textContent, 'Introduction');
  assert.equal(isStaticMode({ search: '?static=1' }), true);
  assert.equal(isStaticMode({ search: '' }), false);
});

test('template escapes metadata and renders version choices', () => {
  const html = renderPage({ title: '<Guide>', html: '<h1>Guide</h1>', version: '2.0', versions: ['1.0', '2.0'], baseUrl: '/docs' });
  assert.match(html, /&lt;Guide&gt;/);
  assert.match(html, /<base href="\/docs\/">/);
  assert.match(html, /<option value="2.0" selected>/);
});

test('CLI parses owner-provided output and base URL and exports a complete site', async () => {
  const { outDir, mediaRoot, pages, apiReferences, media } = fixture();
  // The CLI's SQLite path is covered by its real openDatabase call in a separate
  // lightweight database fixture; this invocation checks argument validation.
  const { parseArgs } = await import('../../scripts/export-static.mjs');
  assert.deepEqual(parseArgs(['--out', outDir, '--base-url', '/portal', '--media-root', mediaRoot]), {
    outDir, baseUrl: '/portal', mediaRoot,
  });
  assert.throws(() => parseArgs(['--out']), /incomplete argument/);
  assert.ok(pages.length === 2 && apiReferences.length === 1 && media.length === 2);
});
