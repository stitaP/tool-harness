// US0442 — PWA installability tests.
// Verifies the manifest, icons, service worker and install prompt handler
// meet the web.dev install criteria and this card's acceptance criteria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const manifest = JSON.parse(read('public/manifest.json'));
const webmanifest = JSON.parse(read('public/manifest.webmanifest'));

function pngSize(file) {
  const buf = readFileSync(path.join(ROOT, file));
  assert.equal(buf.readUInt32BE(0), 0x89504e47, `${file} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('manifest.json has the required install-criteria fields', () => {
  assert.equal(manifest.name, 'QuillDeck');
  assert.ok(manifest.short_name && manifest.short_name.length <= 12, 'short_name <= 12 chars');
  assert.ok(manifest.start_url, 'start_url present');
  assert.ok(['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display), 'display is installable');
  assert.ok(manifest.theme_color, 'theme_color present');
  assert.ok(manifest.background_color, 'background_color present');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
});

test('manifest.json declares 192 and 512 icons (install criteria)', () => {
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192'));
  assert.ok(sizes.includes('512x512'));
});

test('manifest.json declares a maskable icon', () => {
  const maskable = manifest.icons.filter((i) => (i.purpose || '').includes('maskable'));
  assert.ok(maskable.length >= 1, 'at least one maskable icon');
  const sizes = maskable.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
});

test('manifest.json has shortcuts, display_override and categories', () => {
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 1);
  assert.ok(Array.isArray(manifest.display_override) && manifest.display_override.length >= 1);
  assert.ok(Array.isArray(manifest.categories) && manifest.categories.length >= 1);
});

test('manifest.webmanifest stays in parity with manifest.json', () => {
  assert.deepEqual(webmanifest, manifest);
});

test('all icon files exist and are real PNGs of the declared size', () => {
  const required = [72, 96, 128, 144, 152, 192, 384, 512];
  for (const size of required) {
    const rel = `public/icons/icon-${size}.png`;
    assert.ok(existsSync(path.join(ROOT, rel)), `${rel} exists`);
    const { width, height } = pngSize(rel);
    assert.equal(width, size);
    assert.equal(height, size);
    assert.ok(statSync(path.join(ROOT, rel)).size > 100, `${rel} is not a placeholder`);
  }
  for (const size of [192, 512]) {
    const rel = `public/icons/icon-maskable-${size}.png`;
    assert.ok(existsSync(path.join(ROOT, rel)), `${rel} exists`);
    const { width, height } = pngSize(rel);
    assert.equal(width, size);
    assert.equal(height, size);
  }
});

test('every icon referenced by the manifest exists on disk', () => {
  for (const icon of manifest.icons) {
    const rel = path.join('public', icon.src.replace(/^\//, ''));
    assert.ok(existsSync(path.join(ROOT, rel)), `${icon.src} exists`);
  }
});

test('service worker exposes stale-while-revalidate, pending-save queue and sync', async () => {
  const src = read('public/sw.js');
  assert.match(src, /staleWhileRevalidate/);
  assert.match(src, /SYNC_TAG/);
  assert.match(src, /queuePendingSave/);
  assert.match(src, /replayPendingSaves/);
  assert.match(src, /addEventListener\('sync'/);
  assert.match(src, /addEventListener\('fetch'/);
  assert.match(src, /addEventListener\('install'/);
  assert.match(src, /addEventListener\('activate'/);

  // Load the SW in a sandboxed context and exercise its API.
  const listeners = {};
  const cacheStore = new Map();
  const makeCache = () => ({
    match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url),
    put: async (req, res) => { cacheStore.set(typeof req === 'string' ? req : req.url, res); },
    delete: async (req) => cacheStore.delete(typeof req === 'string' ? req : req.url),
    keys: async () => [...cacheStore.keys()].map((u) => ({ url: u })),
  });
  const cachesImpl = {
    open: async () => makeCache(),
    keys: async () => ['quilldeck-shell-quilldeck-v1', 'quilldeck-shell-old'],
    delete: async () => true,
    match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url),
  };
  const selfObj = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
    caches: cachesImpl,
  };
  const fn = new Function('self', 'globalThis', 'fetch', 'Response', 'Request', 'URL', 'setTimeout', src + '\n;return self.QuillDeckSW;');
  const api = fn(selfObj, selfObj, async () => new Response('ok', { status: 200 }), Response, Request, URL, setTimeout);

  assert.equal(typeof api.staleWhileRevalidate, 'function');
  assert.equal(typeof api.queuePendingSave, 'function');
  assert.equal(typeof api.replayPendingSaves, 'function');
  assert.equal(typeof api.handleSync, 'function');
  assert.equal(api.SYNC_TAG, 'quilldeck-sync-saves');

  // Queue a save, then replay it against a fake network.
  const id = await api.queuePendingSave({ url: '/api/files', method: 'POST', body: '{"a":1}' }, { cachesImpl });
  assert.ok(id);
  const result = await api.replayPendingSaves({
    cachesImpl,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  assert.equal(result.replayed, 1);
  assert.equal(result.remaining, 0);

  // handleSync with the wrong tag is a no-op.
  const skipped = await api.handleSync({ tag: 'other-tag' }, { cachesImpl });
  assert.equal(skipped.skipped, true);

  // Sync event listener is registered.
  assert.equal(typeof listeners.sync, 'function');
  assert.equal(typeof listeners.fetch, 'function');
});

test('pwa-install.mjs exposes the install prompt handler and wires beforeinstallprompt', async () => {
  const mod = await import(path.join(ROOT, 'public/js/pwa-install.mjs'));
  assert.equal(typeof mod.PwaInstallPrompt, 'function');
  assert.equal(typeof mod.initPwaInstallPrompt, 'function');
  assert.equal(mod.OFFLINE_BANNER_ID, 'quilldeck-offline-banner');
  assert.equal(mod.INSTALL_BUTTON_ID, 'quilldeck-install-button');

  // Minimal fake DOM.
  const makeEl = (tag) => {
    const el = {
      tag, children: [], attrs: {}, listeners: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return k in this.attrs; },
      addEventListener(n, fn) { (this.listeners[n] ||= []).push(fn); },
      appendChild(c) { this.children.push(c); return c; },
      remove() {},
      set textContent(v) { this._text = v; },
      get textContent() { return this._text; },
      set className(v) { this._cls = v; },
      get className() { return this._cls; },
      set id(v) { this._id = v; },
      get id() { return this._id; },
      set type(v) { this._type = v; },
    };
    return el;
  };
  const body = makeEl('body');
  const doc = {
    body,
    documentElement: body,
    createElement: (t) => makeEl(t),
    getElementById: () => null,
  };
  const winListeners = {};
  const win = {
    addEventListener: (n, fn) => { (winListeners[n] ||= []).push(fn); },
    navigator: { onLine: true },
  };
  const prompt = new mod.PwaInstallPrompt({ document: doc, window: win, installDelay: 0 });
  prompt.init();
  assert.ok(winListeners.beforeinstallprompt, 'beforeinstallprompt listener registered');
  const evt = { preventDefault() { this.defaultPrevented = true; }, prompt: async () => {} };
  prompt.onBeforeInstallPrompt(evt);
  assert.equal(evt.defaultPrevented, true);
  assert.equal(prompt.isInstallButtonVisible(), true);
  const ok = await prompt.promptInstall();
  assert.equal(ok, true);
  assert.equal(prompt.isInstallButtonVisible(), false);
  prompt.destroy();
});

test('index.html links the manifest and registers the service worker', () => {
  const html = read('public/index.html');
  assert.match(html, /manifest\.webmanifest|manifest\.json/);
  const appJs = read('public/app.js');
  assert.match(appJs, /sw\.js/);
});
