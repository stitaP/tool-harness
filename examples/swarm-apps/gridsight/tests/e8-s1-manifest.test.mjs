import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SVG_PATH = join(ROOT, 'public/icons/icon.svg');
const ICON_192 = join(ROOT, 'public/icons/icon-192.png');
const ICON_512 = join(ROOT, 'public/icons/icon-512.png');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function pngSize(buf) {
  // PNG signature (8 bytes) then IHDR: width at offset 16, height at 20.
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'not a PNG file');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('GET /manifest.json returns 200 with the required PWA manifest structure', async () => {
  const res = await fetch(`${base}/manifest.json`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /json/);
  const m = await res.json();

  assert.equal(typeof m.name, 'string');
  assert.ok(m.name.length > 0, 'name must be non-empty');
  assert.equal(typeof m.short_name, 'string');
  assert.ok(m.short_name.length <= 12, 'short_name must be <= 12 chars');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  assert.match(m.theme_color, /^#[0-9a-fA-F]{6}$/);
  assert.match(m.background_color, /^#[0-9a-fA-F]{6}$/);

  assert.ok(Array.isArray(m.icons), 'icons must be an array');
  const sizes = m.icons.map((i) => i.sizes).sort();
  // 192x192 plus the 512x512 icon and the 512x512 maskable icon (US0089).
  assert.deepEqual(sizes, ['192x192', '512x512', '512x512']);
  for (const icon of m.icons) {
    assert.equal(icon.type, 'image/png');
    assert.ok(icon.src.startsWith('/'), 'icon src must be a root-relative path');
  }
});

test('declared icons load over HTTP without 404 and are correctly sized PNGs', async () => {
  const manifest = await (await fetch(`${base}/manifest.json`)).json();
  for (const icon of manifest.icons) {
    const res = await fetch(`${base}${icon.src}`);
    assert.equal(res.status, 200, `${icon.src} must not 404`);
    assert.equal(res.headers.get('content-type'), 'image/png');
    const buf = Buffer.from(await res.arrayBuffer());
    const { width, height } = pngSize(buf);
    const [w, h] = icon.sizes.split('x').map(Number);
    assert.equal(width, w, `${icon.src} width`);
    assert.equal(height, h, `${icon.src} height`);
  }
});

test('icon PNG files exist on disk at the declared paths', () => {
  assert.ok(existsSync(ICON_192), 'public/icons/icon-192.png missing');
  assert.ok(existsSync(ICON_512), 'public/icons/icon-512.png missing');
  assert.equal(pngSize(readFileSync(ICON_192)).width, 192);
  assert.equal(pngSize(readFileSync(ICON_512)).width, 512);
});

test('index.html includes the manifest link tag', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<link[^>]*rel="manifest"[^>]*href="\/manifest\.json"[^>]*>/);
});

test('icon build fails when the SVG source is missing', () => {
  const hidden = SVG_PATH + '.bak';
  renameSync(SVG_PATH, hidden);
  try {
    assert.throws(
      () => execFileSync(process.execPath, [join(ROOT, 'scripts/generate-icons.mjs')], { stdio: 'pipe' }),
      (err) => err.status === 1,
      'generate-icons.mjs must exit 1 when icon.svg is missing',
    );
  } finally {
    renameSync(hidden, SVG_PATH);
  }
  assert.ok(existsSync(SVG_PATH), 'icon.svg must be restored after the test');
});
