// US0256: PWA scaffold acceptance tests. Run: node --test tests/frontend/pwa.test.mjs
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createPortalForgeServer } from '../../server.mjs';
import { currentTool, loadSuiteTools, registerServiceWorker, renderSuiteMenu } from '../../public/shared/suite-menu.mjs';
import { CACHE_NAME, CACHE_VERSION, STATIC_ASSETS, createAppShellController } from '../../public/sw.js';

let server;
let baseUrl;
before(async () => {
  server = createPortalForgeServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((resolve) => server.close(resolve)); });

describe('PWA HTTP shell', () => {
  it('GET / returns portal HTML with the suite menu and PWA links', async () => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    const html = await response.text();
    assert.match(html, /<suite-menu\s+data-tool="portal"><\/suite-menu>/);
    assert.match(html, /<link rel="manifest" href="\/manifest\.json">/);
    assert.match(html, /<script type="module" src="\/shared\/suite-menu\.mjs"><\/script>/);
  });

  for (const tool of ['vid', 'img', 'ai', 'portal']) {
    it(`GET /${tool}/ returns its shell with ${tool} active`, async () => {
      const response = await fetch(`${baseUrl}/${tool}/`);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, new RegExp(`<suite-menu data-tool="${tool}"></suite-menu>`));
      assert.match(html, new RegExp(`src="/${tool}/main\\.mjs"`));
      assert.match(html, /PortalForge/);
    });
  }

  it('GET /manifest.json returns a valid installable PortalForge manifest', async () => {
    const response = await fetch(`${baseUrl}/manifest.json`);
    assert.equal(response.status, 200);
    const manifest = await response.json();
    assert.equal(manifest.name, 'PortalForge');
    assert.equal(manifest.short_name, 'PortalForge');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
    assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
    assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
    for (const icon of manifest.icons) {
      const iconResponse = await fetch(`${baseUrl}${icon.src}`);
      assert.equal(iconResponse.status, 200);
      assert.equal(iconResponse.headers.get('content-type'), 'image/png');
      const bytes = new Uint8Array(await iconResponse.arrayBuffer());
      assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    }
  });

  it('GET /sw.js serves the worker and pages register it', async () => {
    const response = await fetch(`${baseUrl}/sw.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
    const worker = await response.text();
    assert.match(worker, /addEventListener\('install'/);
    assert.match(worker, /addEventListener\('fetch'/);
    assert.match(worker, /CACHE_PREFIX/);
    const registrations = [];
    await registerServiceWorker({ serviceWorker: { register: (...args) => { registrations.push(args); return Promise.resolve({}); } } });
    assert.deepEqual(registrations, [['/sw.js']]);
  });
});

// Minimal DOM test double: exercises the real menu renderer and event handlers.
class FakeClassList {
  constructor(element) { this.element = element; this.values = new Set(); }
  add(value) { this.values.add(value); }
  toggle(value) { if (this.values.has(value)) { this.values.delete(value); return false; } this.values.add(value); return true; }
  contains(value) { return this.values.has(value); }
}
class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.classList = new FakeClassList(this);
    this.listeners = new Map();
  }
  set className(value) { this.classList.values = new Set(value.split(' ').filter(Boolean)); }
  get className() { return [...this.classList.values].join(' '); }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  click() { this.listeners.get('click')?.(); }
}

describe('responsive suite menu', () => {
  it('renders four tools, highlights Vid and toggles the hamburger', async () => {
    const doc = { createElement: (tag) => new FakeElement(tag, doc) };
    const host = new FakeElement('suite-menu', doc);
    const tools = await loadSuiteTools(async () => ({ ok: true, json: async () => ({ tools: [
      { id: 'portal', name: 'PortalForge', path: '/', icon: 'P' },
      { id: 'vid', name: 'PortalForge Vid', path: '/vid/', icon: 'V' },
      { id: 'img', name: 'PortalForge Img', path: '/img/', icon: 'I' },
      { id: 'ai', name: 'PortalForge AI', path: '/ai/', icon: 'A' },
    ] }) }));
    const { nav, toggle } = renderSuiteMenu(host, tools, 'vid');
    assert.equal(nav.children.length, 4);
    assert.equal(nav.children[1].getAttribute('aria-current'), 'page');
    assert.ok(nav.children[1].classList.contains('is-active'));
    assert.equal(nav.children[0].getAttribute('aria-current'), undefined);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(nav.classList.contains('is-open'), false);
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(nav.classList.contains('is-open'), true);
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(nav.classList.contains('is-open'), false);
    assert.equal(currentTool('/vid/project'), 'vid');
    assert.equal(currentTool('/'), 'portal');
  });

  it('collapses below 640px with a mobile-first media query', async () => {
    const css = await readFile(new URL('../../public/shared/styles.css', import.meta.url), 'utf8');
    assert.match(css, /@media \(max-width: 639px\)/);
    assert.match(css, /\.suite-menu-toggle \{ display: inline-flex/);
    assert.match(css, /\.suite-nav \{ display: none;/);
    assert.match(css, /\.suite-nav\.is-open \{ display: flex;/);
  });
});

function fakeCaches() {
  const stores = new Map();
  const keyFor = (request) => typeof request === 'string' ? request : request.url;
  const cacheFor = (name) => ({
    addAll: async (requests) => { for (const request of requests) stores.get(name).set(request, new Response(`cached:${request}`)); },
    put: async (request, response) => { stores.get(name).set(keyFor(request), response); },
    match: async (request) => stores.get(name).get(keyFor(request)),
  });
  return {
    stores,
    open: async (name) => { if (!stores.has(name)) stores.set(name, new Map()); return cacheFor(name); },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (request) => { for (const store of stores.values()) if (store.has(keyFor(request))) return store.get(keyFor(request)); },
  };
}

describe('versioned service-worker caching', () => {
  it('pre-caches static assets and removes stale versions', async () => {
    const caches = fakeCaches();
    const controller = createAppShellController({ caches, fetch: fetch });
    await controller.install();
    assert.equal(controller.cacheName, `portalforge-static-${CACHE_VERSION}`);
    assert.equal(caches.stores.get(CACHE_NAME).size, STATIC_ASSETS.length);
    await caches.open('portalforge-static-v0');
    assert.deepEqual(await controller.cleanOldCaches(), ['portalforge-static-v0']);
  });

  it('uses cache-first for static assets and network-first for API', async () => {
    const caches = fakeCaches();
    let networkCalls = 0;
    const controller = createAppShellController({ caches, fetch: async () => { networkCalls++; return new Response('network'); } });
    const staticRequest = new Request('http://localhost/shared/styles.css');
    assert.equal(await (await controller.handleFetch(staticRequest)).text(), 'network');
    assert.equal(await (await controller.handleFetch(staticRequest)).text(), 'network');
    assert.equal(networkCalls, 1);
    const apiRequest = new Request('http://localhost/api/suite-menu');
    await controller.handleFetch(apiRequest);
    await controller.handleFetch(apiRequest);
    assert.equal(networkCalls, 3);
  });

  it('falls back to cached index.html for offline navigation', async () => {
    const caches = fakeCaches();
    const controller = createAppShellController({ caches, fetch: async () => { throw new Error('offline'); } });
    await controller.install();
    const navigation = new Request('http://localhost/vid/missing');
    Object.defineProperty(navigation, 'mode', { value: 'navigate' });
    const response = await controller.handleFetch(navigation);
    assert.equal(await response.text(), 'cached:/index.html');
  });
});
