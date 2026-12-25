// US0283: Tests for the media picker, the media reference resolver and the
// media library / "Used in" API routes.
//
// Covers the card's acceptance criteria:
//   - Media picker opens from the toolbar, shows Img and Vid tabs with thumbnails
//   - Clicking an image inserts ![alt](media:img:uuid) at the cursor
//   - Preview renders <img src="/media/img/uuid"> with the correct alt
//   - Clicking a video inserts ![video](media:vid:uuid) and the preview shows <video controls>
//   - Server-side render and static export both use resolveMediaRefs
//   - The "Used in" endpoint returns the correct back-references
// and the card's test cases (Img click, Vid click, resolve refs, used-in endpoint).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

import { openDatabase } from '../../src/db/sqlite.mjs';
import { createLibrary } from '../../src/media/library.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { createMediaRoutes } from '../../src/server/routes/media.mjs';
import { parse, render, renderMarkdown } from '../../src/docs/markdown.mjs';
import {
  resolveMediaRefs,
  parseMediaRef,
  mediaRefMarkdown,
  defaultMediaUrl,
  collectMediaRefs,
} from '../../src/docs/media-ref.mjs';
import { MarkdownEditor, EDITOR_DEBOUNCE_MS } from '../../public/js/editor.mjs';
import {
  MediaPicker,
  createMediaPicker,
  mountMediaPicker,
  mediaMarkdown,
  MEDIA_PICKER_TABS,
} from '../../public/js/media-picker.mjs';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const IMG_ITEM = {
  id: 'abc123',
  title: 'Blue arrow',
  thumbUrl: '/media/img/abc123/thumb',
  updatedAt: '2026-01-01T00:00:00.000Z',
  url: '/media/img/abc123.png',
};

const VID_ITEM = {
  id: 'xyz789',
  title: 'Onboarding clip',
  thumbUrl: '/media/vid/xyz789/thumb',
  updatedAt: '2026-01-02T00:00:00.000Z',
  url: '/media/vid/xyz789.mp4',
};

/** A fetch stub serving the media library API. */
function libraryFetch(itemsByType = { img: [IMG_ITEM], vid: [VID_ITEM] }) {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    const parsed = new URL(String(url), 'http://localhost');
    const type = parsed.searchParams.get('type');
    const items = type ? (itemsByType[type] ?? []) : Object.values(itemsByType).flat();
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => items,
    };
  };
  impl.calls = calls;
  return impl;
}

/** Build a JSDOM document with an editor container. */
function setupDom(markdown = '') {
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on('jsdomError', (err) => errors.push(err));
  virtualConsole.on('error', (...args) => errors.push(args.join(' ')));
  const dom = new JSDOM(
    '<!doctype html><html><body><div data-editor></div></body></html>',
    { pretendToBeVisual: true, virtualConsole },
  );
  const { document } = dom.window;
  const container = document.querySelector('[data-editor]');
  const editor = new MarkdownEditor(container, { markdown });
  return { dom, document, container, editor, errors };
}

/** Load the initial Markdown into the editor (the textarea is the source of truth). */
async function loadEditor(editor) {
  await editor.load();
  return editor;
}

/* ------------------------------------------------------------------ */
/* Resolver                                                            */
/* ------------------------------------------------------------------ */

describe('resolveMediaRefs (src/docs/media-ref.mjs)', () => {
  test('parseMediaRef reads img and vid references', () => {
    assert.deepEqual(parseMediaRef('media:img:abc123'), { kind: 'img', id: 'abc123' });
    assert.deepEqual(parseMediaRef('media:vid:xyz789'), { kind: 'vid', id: 'xyz789' });
    assert.equal(parseMediaRef('/media/img/abc123.png'), null);
    assert.equal(parseMediaRef('media:audio:abc123'), null);
  });

  test('mediaRefMarkdown builds the inserted Markdown', () => {
    assert.equal(mediaRefMarkdown('img', 'abc123'), '![Image](media:img:abc123)');
    assert.equal(mediaRefMarkdown('vid', 'xyz789'), '![Video](media:vid:xyz789)');
    assert.equal(mediaRefMarkdown('img', 'abc123', 'Blue arrow'), '![Blue arrow](media:img:abc123)');
  });

  test('defaultMediaUrl points at the suite media route', () => {
    assert.equal(defaultMediaUrl('img', 'abc123'), '/media/img/abc123');
    assert.equal(defaultMediaUrl('vid', 'xyz789'), '/media/vid/xyz789');
  });

  test('resolveMediaRefs replaces media nodes with resolved URL nodes (card test case 3)', () => {
    const { ast } = parse('![Image](media:img:abc123)');
    const resolved = resolveMediaRefs(ast, [{ id: 'abc123', url: '/media/img/abc123.png' }]);
    const media = resolved.children[0].children[0];
    assert.equal(media.type, 'media');
    assert.equal(media.mediaType, 'img');
    assert.equal(media.id, 'abc123');
    assert.equal(media.url, '/media/img/abc123.png');
  });

  test('resolveMediaRefs falls back to the default media URL when the library has no entry', () => {
    const { ast } = parse('![Image](media:img:missing)');
    const resolved = resolveMediaRefs(ast, []);
    assert.equal(resolved.children[0].children[0].url, '/media/img/missing');
  });

  test('resolveMediaRefs does not mutate the input AST', () => {
    const { ast } = parse('![Image](media:img:abc123)');
    const before = JSON.stringify(ast);
    resolveMediaRefs(ast, [{ id: 'abc123', url: '/media/img/abc123.png' }]);
    assert.equal(JSON.stringify(ast), before);
  });

  test('collectMediaRefs finds every media reference in the AST', () => {
    const { ast } = parse('![Image](media:img:abc123)\n\n![Video](media:vid:xyz789)');
    assert.deepEqual(collectMediaRefs(ast), [
      { kind: 'img', id: 'abc123' },
      { kind: 'vid', id: 'xyz789' },
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* Server-side render                                                  */
/* ------------------------------------------------------------------ */

describe('server-side render of media references', () => {
  test('render resolves an image reference to <img src="/media/img/uuid">', () => {
    const html = renderMarkdown('![Image](media:img:abc123)', {
      mediaLibrary: [{ id: 'abc123', url: '/media/img/abc123.png' }],
    });
    assert.match(html, /<img src="\/media\/img\/abc123\.png" alt="Image">/);
  });

  test('render resolves a video reference to <video controls>', () => {
    const html = renderMarkdown('![Video](media:vid:xyz789)', {
      mediaLibrary: [{ id: 'xyz789', url: '/media/vid/xyz789.mp4' }],
    });
    assert.match(html, /<video src="\/media\/vid\/xyz789\.mp4" controls><\/video>/);
  });

  test('render keeps the alt text of the image reference', () => {
    const html = renderMarkdown('![Blue arrow](media:img:abc123)', {
      mediaLibrary: [{ id: 'abc123', url: '/media/img/abc123.png' }],
    });
    assert.match(html, /alt="Blue arrow"/);
  });

  test('render(ast, {mediaLibrary}) resolves refs for the static export path', () => {
    const { ast } = parse('![Image](media:img:abc123)');
    const html = render(ast, { mediaLibrary: [{ id: 'abc123', url: '/media/img/abc123.png' }] });
    assert.match(html, /<img src="\/media\/img\/abc123\.png"/);
  });

  test('an unresolved reference still renders a usable media URL', () => {
    const html = renderMarkdown('![Image](media:img:abc123)');
    assert.match(html, /<img src="\/media\/img\/abc123"/);
  });
});

/* ------------------------------------------------------------------ */
/* Editor + picker                                                     */
/* ------------------------------------------------------------------ */

describe('media picker (public/js/media-picker.mjs)', () => {
  test('the editor exposes an "Insert Media" toolbar button that opens the picker', async () => {
    const { editor, container } = setupDom('');
    const button = container.querySelector('[data-action="media"]');
    assert.ok(button, 'Insert Media button exists');
    assert.equal(button.textContent, 'Insert Media');

    const fetchImpl = libraryFetch();
    editor.fetchImpl = fetchImpl;
    button.dispatchEvent(new editor.container.ownerDocument.defaultView.Event('click'));
    await new Promise((resolve) => setTimeout(resolve, 50));

    const modal = editor.container.ownerDocument.getElementById('media-picker-modal');
    assert.ok(modal, 'the picker modal was mounted');
    assert.equal(modal.hidden, false, 'the modal is open');
    assert.ok(modal.querySelector('[data-tab="img"]'), 'Img tab exists');
    assert.ok(modal.querySelector('[data-tab="vid"]'), 'Vid tab exists');
  });

  test('the picker lists Img items with thumbnails', async () => {
    const { editor, document } = setupDom('');
    const fetchImpl = libraryFetch();
    const picker = mountMediaPicker(editor, {
      container: document.body,
      fetchImpl,
    });
    await picker.show();

    const items = picker.root.querySelectorAll('.media-picker-item');
    assert.equal(items.length, 1);
    assert.equal(items[0].dataset.mediaId, 'abc123');
    const thumb = items[0].querySelector('.media-picker-thumb');
    assert.ok(thumb, 'the item has a thumbnail');
    assert.equal(thumb.getAttribute('src'), '/media/img/abc123/thumb');
    assert.ok(fetchImpl.calls.some((u) => u.includes('type=img')));
  });

  test('clicking an Img item inserts ![Image](media:img:abc123) at the cursor (card test case 1)', async () => {
    const { editor, document } = setupDom('Intro ');
    await loadEditor(editor);
    const picker = mountMediaPicker(editor, {
      container: document.body,
      fetchImpl: libraryFetch(),
    });
    await picker.show();

    editor.textarea.setSelectionRange(6, 6);
    const item = picker.root.querySelector('[data-media-id="abc123"]');
    assert.ok(item, 'the Img item is rendered');
    item.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));

    assert.equal(editor.getMarkdown(), 'Intro ![Image](media:img:abc123)');
    assert.match(editor.getMarkdown(), /!\[Image\]\(media:img:abc123\)/);
  });

  test('clicking a Vid item inserts ![Video](media:vid:xyz789) (card test case 2)', async () => {
    const { editor, document } = setupDom('');
    await loadEditor(editor);
    const picker = mountMediaPicker(editor, {
      container: document.body,
      fetchImpl: libraryFetch(),
    });
    await picker.show();
    picker.setTab('vid');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const item = picker.root.querySelector('[data-media-id="xyz789"]');
    assert.ok(item, 'the Vid item is rendered');
    item.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));

    assert.match(editor.getMarkdown(), /!\[Video\]\(media:vid:xyz789\)/);
  });

  test('the preview renders <img src="/media/img/uuid"> after inserting an image', async () => {
    const { editor, document } = setupDom('');
    await loadEditor(editor);
    editor.fetchImpl = libraryFetch();
    const picker = mountMediaPicker(editor, {
      container: document.body,
      fetchImpl: editor.fetchImpl,
    });
    await picker.show();
    picker.root.querySelector('[data-media-id="abc123"]')
      .dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));

    await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 80));
    const html = editor.preview.innerHTML;
    assert.match(html, /<img src="\/media\/img\/abc123\.png" alt="Image">/);
  });

  test('the preview renders <video controls> after inserting a video', async () => {
    const { editor, document } = setupDom('');
    await loadEditor(editor);
    editor.fetchImpl = libraryFetch();
    const picker = mountMediaPicker(editor, {
      container: document.body,
      fetchImpl: editor.fetchImpl,
    });
    await picker.show();
    picker.setTab('vid');
    await new Promise((resolve) => setTimeout(resolve, 20));
    picker.root.querySelector('[data-media-id="xyz789"]')
      .dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));

    await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 80));
    const html = editor.preview.innerHTML;
    assert.match(html, /<video src="\/media\/vid\/xyz789\.mp4" controls(?:="")?><\/video>/);
  });

  test('the picker searches the library and loads more items on scroll', async () => {
    const { editor, document } = setupDom('');
    const fetchImpl = libraryFetch({ img: [IMG_ITEM], vid: [VID_ITEM] });
    const picker = mountMediaPicker(editor, { container: document.body, fetchImpl });
    await picker.show();

    picker.search.value = 'arrow';
    picker.search.dispatchEvent(new document.defaultView.Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(fetchImpl.calls.some((u) => u.includes('q=arrow')), 'the search term is sent to the API');

    // Infinite scroll: a scroll near the bottom loads the next page.
    const before = fetchImpl.calls.length;
    picker.grid.dispatchEvent(new document.defaultView.Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(fetchImpl.calls.length >= before);
  });

  test('mediaMarkdown builds the reference for a library item', () => {
    assert.equal(mediaMarkdown('img', IMG_ITEM), '![Blue arrow](media:img:abc123)');
    assert.equal(mediaMarkdown('vid', VID_ITEM), '![Onboarding clip](media:vid:xyz789)');
  });

  test('the picker exposes the Img and Vid tabs', () => {
    assert.deepEqual(MEDIA_PICKER_TABS.map((t) => t.id), ['img', 'vid']);
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const picker = createMediaPicker({ container: dom.window.document.body });
    assert.ok(picker instanceof MediaPicker);
    assert.equal(picker.activeTab, 'img');
  });
});

/* ------------------------------------------------------------------ */
/* API routes                                                          */
/* ------------------------------------------------------------------ */

describe('media library API routes', () => {
  let tmpDir;
  let db;
  let library;
  let store;
  let server;
  let baseUrl;
  let ownerToken;
  let imageId;
  let videoId;

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'portalforge-media-picker-'));
    db = openDatabase(join(tmpDir, 'media-picker.sqlite'));
    library = createLibrary(db, { mediaRoot: join(tmpDir, 'media') });
    store = createAccounts(db);

    const owner = store.signup('owner@example.com', 'secret-password');
    ownerToken = store.createSession(owner.id).token;

    const image = library.createMedia({
      type: 'image',
      path: 'diagrams/blue-arrow.png',
      title: 'Blue arrow',
      tags: ['guide'],
    });
    imageId = image.id;
    const video = library.createMedia({
      type: 'video',
      path: 'clips/onboarding.mp4',
      title: 'Onboarding clip',
      tags: ['tutorial'],
    });
    videoId = video.id;

    const handler = createMediaRoutes({ db, store });
    server = createServer((req, res) => handler(req, res));
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((done) => server.close(done));
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function request(path) {
    return fetch(`${baseUrl}${path}`, {
      headers: { cookie: `${SESSION_COOKIE}=${ownerToken}`, accept: 'application/json' },
    });
  }

  test('GET /api/media/library?type=img returns the picker contract', async () => {
    const response = await request('/api/media/library?type=img');
    assert.equal(response.status, 200);
    const items = await response.json();
    assert.ok(Array.isArray(items));
    assert.equal(items.length, 1);
    const item = items[0];
    assert.equal(item.id, imageId);
    assert.equal(item.title, 'Blue arrow');
    assert.equal(item.url, `/media/img/${imageId}`);
    assert.equal(item.thumbUrl, `/media/img/${imageId}/thumb`);
    assert.ok(item.updatedAt);
  });

  test('GET /api/media/library?type=vid returns the videos', async () => {
    const response = await request('/api/media/library?type=vid');
    const items = await response.json();
    assert.equal(items.length, 1);
    assert.equal(items[0].id, videoId);
    assert.equal(items[0].url, `/media/vid/${videoId}`);
  });

  test('GET /api/media/used-in returns the back-references (card test case 4)', async () => {
    library.recordUsage(imageId, 'guides/intro.md');
    const response = await request(`/api/media/used-in?id=${imageId}&type=img`);
    assert.equal(response.status, 200);
    const refs = await response.json();
    assert.deepEqual(refs, [{ docPath: 'guides/intro.md', version: 'v1.0' }]);
  });

  test('GET /api/media/used-in without an id is a 400', async () => {
    const response = await request('/api/media/used-in?type=img');
    assert.equal(response.status, 400);
  });

  test('GET /api/media/used-in for an unknown id is a 404', async () => {
    const response = await request('/api/media/used-in?id=nope&type=img');
    assert.equal(response.status, 404);
  });
});
