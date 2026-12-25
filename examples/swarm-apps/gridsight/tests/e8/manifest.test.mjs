import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ICON_192 = join(ROOT, 'public/icons/icon-192.png');
const ICON_512 = join(ROOT, 'public/icons/icon-512.png');
const ICON_MASKABLE = join(ROOT, 'public/icons/icon-maskable-512.png');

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

test('Manifest JSON schema validation', async () => {
  const res = await fetch(`${base}/manifest.json`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /json/);
  const m = await res.json();

  // Required fields
  assert.equal(typeof m.name, 'string', 'name must be a string');
  assert.ok(m.name.length > 0, 'name must be non-empty');
  assert.equal(typeof m.short_name, 'string', 'short_name must be a string');
  assert.ok(m.short_name.length > 0, 'short_name must be non-empty');
  assert.equal(typeof m.description, 'string', 'description must be a string');
  assert.equal(m.start_url, '/', 'start_url must be /');
  assert.equal(m.display, 'standalone', 'display must be standalone');
  assert.match(m.theme_color, /^#[0-9a-fA-F]{6}$/, 'theme_color must be hex color');
  assert.match(m.background_color, /^#[0-9a-fA-F]{6}$/, 'background_color must be hex color');
  
  // prefer_related_applications must be false
  assert.equal(m.prefer_related_applications, false, 'prefer_related_applications must be false');

  // Icons array validation
  assert.ok(Array.isArray(m.icons), 'icons must be an array');
  assert.ok(m.icons.length >= 2, 'must have at least 2 icons');
  
  const sizes = m.icons.map((i) => i.sizes).sort();
  assert.deepEqual(sizes, ['192x192', '512x512', '512x512'], 'must have 192x192 and 512x512 icons (including maskable)');
  
  for (const icon of m.icons) {
    assert.equal(icon.type, 'image/png', 'icon type must be image/png');
    assert.ok(icon.src.startsWith('/'), 'icon src must be a root-relative path');
    assert.ok(typeof icon.purpose === 'string', 'icon purpose must be a string');
  }
});

test('Manifest includes maskable icon for Android', async () => {
  const res = await fetch(`${base}/manifest.json`);
  assert.equal(res.status, 200);
  const m = await res.json();

  const maskableIcon = m.icons.find((i) => i.purpose === 'maskable');
  assert.ok(maskableIcon, 'must have a maskable icon');
  assert.equal(maskableIcon.sizes, '512x512', 'maskable icon must be 512x512');
});

test('Icon file existence and dimensions', () => {
  // Check 192x192 icon
  assert.ok(existsSync(ICON_192), 'public/icons/icon-192.png must exist');
  const buf192 = readFileSync(ICON_192);
  const size192 = pngSize(buf192);
  assert.equal(size192.width, 192, 'icon-192.png width must be 192');
  assert.equal(size192.height, 192, 'icon-192.png height must be 192');

  // Check 512x512 icon
  assert.ok(existsSync(ICON_512), 'public/icons/icon-512.png must exist');
  const buf512 = readFileSync(ICON_512);
  const size512 = pngSize(buf512);
  assert.equal(size512.width, 512, 'icon-512.png width must be 512');
  assert.equal(size512.height, 512, 'icon-512.png height must be 512');

  // Check maskable 512x512 icon
  assert.ok(existsSync(ICON_MASKABLE), 'public/icons/icon-maskable-512.png must exist');
  const bufMaskable = readFileSync(ICON_MASKABLE);
  const sizeMaskable = pngSize(bufMaskable);
  assert.equal(sizeMaskable.width, 512, 'icon-maskable-512.png width must be 512');
  assert.equal(sizeMaskable.height, 512, 'icon-maskable-512.png height must be 512');
});

test('Icons load over HTTP without 404', async () => {
  const manifest = await (await fetch(`${base}/manifest.json`)).json();
  for (const icon of manifest.icons) {
    const res = await fetch(`${base}${icon.src}`);
    assert.equal(res.status, 200, `${icon.src} must not 404`);
    assert.equal(res.headers.get('content-type'), 'image/png');
  }
});

test('HTML includes manifest link', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<link[^>]*rel="manifest"[^>]*href="\/manifest\.json"[^>]*>/);
});

test('HTML includes iOS meta tags', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  
  // Apple touch icon
  assert.match(html, /<link[^>]*rel="apple-touch-icon"[^>]*href="\/icons\/icon-512\.png"[^>]*>/);
  
  // Mobile web app capable
  assert.match(html, /<meta[^>]*name="apple-mobile-web-app-capable"[^>]*content="yes"[^>]*>/);
  
  // Status bar style
  assert.match(html, /<meta[^>]*name="apple-mobile-web-app-status-bar-style"[^>]*content="default"[^>]*>/);
});