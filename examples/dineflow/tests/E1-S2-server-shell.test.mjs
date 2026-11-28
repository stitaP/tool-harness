import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../apps/console/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_PUBLIC = path.resolve(__dirname, '..', 'apps', 'console', 'public');
const ROOT_PUBLIC = path.resolve(__dirname, '..', 'public');

function startServer() {
  const server = createServer({ publicDir: CONSOLE_PUBLIC });
  const addressPromise = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: address.port });
    });
  });
  return addressPromise;
}

async function getJson(port, pathname) {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`);
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, contentType: res.headers.get('content-type') || '', body };
}

test('E1-S2: service worker path returns the service worker response', async () => {
  const { server, port } = await startServer();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/sw.js`);
    const body = await res.text();
    assert.equal(res.status, 200, 'service worker request should return 200');
    assert.match(res.headers.get('content-type') || '', /javascript/, 'service worker should be served as javascript');
    assert.ok(body.length > 0, 'service worker response body should not be empty');
    assert.match(body, /self\.addEventListener/, 'service worker response should register a service worker');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E1-S2: manifest path returns the installable web app manifest', async () => {
  const { server, port } = await startServer();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
    const body = await res.text();
    assert.equal(res.status, 200, 'manifest request should return 200');
    assert.match(res.headers.get('content-type') || '', /manifest\+json/, 'manifest should be served as application/manifest+json');
    const parsed = JSON.parse(body);
    assert.equal(typeof parsed.name, 'string');
    assert.ok(parsed.name.length > 0, 'manifest should have a name');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E1-S2: health endpoint returns ok', async () => {
  const { server, port } = await startServer();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await res.json();
    assert.equal(res.status, 200, 'health request should return 200');
    assert.equal(body.status, 'ok', 'health body should report ok');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E1-S2: server is created from Node built-in http server without a new framework', async () => {
  const server = createServer({ publicDir: CONSOLE_PUBLIC });
  try {
    assert.ok(server instanceof http.Server, 'server should be an instance of Node http.Server');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('E1-S2: installable shell files exist under the required paths', () => {
  assert.ok(fs.existsSync(path.join(CONSOLE_PUBLIC, 'manifest.webmanifest')), 'apps/console/public/manifest.webmanifest should exist');
  assert.ok(fs.existsSync(path.join(CONSOLE_PUBLIC, 'sw.js')), 'apps/console/public/sw.js should exist');
  assert.ok(fs.existsSync(path.join(ROOT_PUBLIC, 'manifest.webmanifest')), 'public/manifest.webmanifest should exist');
  assert.ok(fs.existsSync(path.join(ROOT_PUBLIC, 'sw.js')), 'public/sw.js should exist');
});
