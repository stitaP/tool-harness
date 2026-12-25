import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { existsSync } from 'node:fs';

// Playwright is an optional dependency: the PWA browser test is skipped when
// the package (or a browser binary) is not available in this environment.
let chromium = null;
try {
  ({ chromium } = await import('playwright'));
} catch {
  chromium = null;
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_DIR = join(ROOT, 'public');
const APP_SHELL = JSON.parse(await readFile(join(PUBLIC_DIR, 'precache-manifest.json'), 'utf8'));
const WORKBOOK_FIXTURE = {
  id: 'book-round-trip',
  sheets: [{ name: 'Sheet1', data: [{ cell: 'A1', value: 'offline ✓' }] }],
  activeSheetIndex: 0,
};
// The sandbox cannot write Playwright's default ~/Library/Caches directory.
// Use its installed browser when present, while retaining normal CI discovery.
const LOCAL_BROWSER = '/tmp/gridsight-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

async function startAppServer() {
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/api/auth/me') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"status":"ok"}');
      return;
    }
    const relative = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^[/\\]+/, '');
    const file = join(pathname.startsWith('/src/') ? ROOT : PUBLIC_DIR, relative);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function waitForServiceWorker(page) {
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return Boolean(navigator.serviceWorker.controller && registration?.active);
  });
}

async function readCachedWorkbook(page) {
  return page.evaluate(async () => {
    const { getWorkbook } = await import('/src/offline/workbook-cache.mjs');
    return getWorkbook('book-round-trip');
  });
}

test('PWA serves the complete shell and last workbook offline, reloads, then recovers online', {
  timeout: 120_000,
  skip: chromium ? false : 'playwright is not installed in this environment',
}, async t => {
  const { server, origin } = await startAppServer();
  const browser = await chromium.launch({
    headless: true,
    ...(existsSync(LOCAL_BROWSER) ? { executablePath: LOCAL_BROWSER } : {}),
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', error => console.error('E2E page error:', error.message));
  page.on('console', message => {
    if (message.type() === 'error') console.error('E2E browser error:', message.text());
  });
  t.after(async () => {
    await context.close();
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });

  await page.goto(origin, { waitUntil: 'networkidle' });
  await waitForServiceWorker(page);
  await page.evaluate(async workbook => {
    const { saveWorkbook } = await import('/src/offline/workbook-cache.mjs');
    await saveWorkbook(workbook.id, workbook);
  }, WORKBOOK_FIXTURE);

  // Populate runtime caches for resources outside the precache manifest.
  await page.reload({ waitUntil: 'networkidle' });
  await waitForServiceWorker(page);
  const cachedUrls = await page.evaluate(async () => {
    const cache = await caches.open('gridsight-shell-gridsight-v1');
    return (await cache.keys()).map(request => new URL(request.url).pathname);
  });
  for (const url of APP_SHELL) {
    assert.ok(cachedUrls.includes(url), `service worker must cache ${url}`);
  }

  await context.setOffline(true);
  const offlineResponses = new Map();
  page.on('response', response => offlineResponses.set(new URL(response.url()).pathname, response));
  await page.reload({ waitUntil: 'networkidle' });
  await waitForServiceWorker(page);
  assert.equal(await page.title(), 'GridSight');
  assert.equal(await page.locator('h1').textContent(), 'GridSight');

  const shellResults = await page.evaluate(async urls => Promise.all(urls.map(async url => {
    const response = await fetch(url);
    return { url, ok: response.ok, fromServiceWorker: Boolean(response.headers.get('content-length') || response.body), bytes: (await response.arrayBuffer()).byteLength };
  })), APP_SHELL);
  for (const result of shellResults) {
    assert.ok(result.ok, `${result.url} loads offline`);
    assert.ok(result.bytes > 0, `${result.url} has cached content`);
  }
  assert.ok(offlineResponses.get('/index.html')?.fromServiceWorker(), 'offline navigation is served by the service worker');
  assert.ok(offlineResponses.get('/css/app.css')?.fromServiceWorker(), 'offline CSS is served by the service worker');
  assert.ok(offlineResponses.get('/js/app.mjs')?.fromServiceWorker(), 'offline JS is served by the service worker');
  assert.deepEqual(await readCachedWorkbook(page), WORKBOOK_FIXTURE);

  await context.setOffline(false);
  const health = await page.evaluate(async () => (await fetch('/health')).json());
  assert.deepEqual(health, { status: 'ok' });
});
