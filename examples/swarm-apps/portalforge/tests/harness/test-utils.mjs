// US0331: Test utilities for e2e tests: start/stop the full PortalForge
// server on a random port, seed a test database, log in as a role, and
// create tiny test image/video fixtures.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPortalForgeServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/database.mjs';
import { hashPassword } from '../../src/auth/accounts.mjs';

/**
 * Start the full PortalForge server on a random port with an in-memory
 * database.
 *
 * @param {object} [options]
 * @param {import('node:sqlite').DatabaseSync} [options.db] - reuse an existing db
 * @returns {Promise<{server: import('node:http').Server, baseUrl: string, port: number, db: import('node:sqlite').DatabaseSync, close: () => Promise<void>}>}
 */
export async function startTestServer(options = {}) {
  const db = options.db ?? openDatabase(':memory:');
  const server = createPortalForgeServer({ db, log: () => {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const close = () =>
    new Promise((resolve) => {
      server.close(() => {
        try { db.close(); } catch { /* already closed */ }
        resolve();
      });
    });
  return { server, baseUrl, port, db, close };
}

/**
 * Stop a server started with startTestServer().
 * @param {{server: import('node:http').Server, db?: import('node:sqlite').DatabaseSync, close?: () => Promise<void>}} ctx
 */
export async function stopTestServer(ctx) {
  if (ctx?.close) return ctx.close();
  if (!ctx?.server) return;
  await new Promise((resolve) => ctx.server.close(resolve));
  try { ctx.db?.close(); } catch { /* already closed */ }
}

/**
 * Seed the test database with one account per role plus a small API catalog
 * (one REST API with one version and one operation).
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Promise<{users: Record<string, {id:string, email:string, password:string, role:string}>, api: {catalogId:string, versionId:string, operationId:string}}>}
 */
export async function seedTestDb(db) {
  const passwords = {
    owner: 'owner-password-1',
    writer: 'writer-password-1',
    reader: 'reader-password-1',
  };
  const users = {};
  for (const role of ['owner', 'writer', 'reader']) {
    const email = `${role}@test.local`;
    const id = `${role}-test-id`;
    db.prepare('INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(id, email, await hashPassword(passwords[role]), role);
    users[role] = { id, email, password: passwords[role], role };
  }

  const catalogId = 'api-catalog-1';
  const versionId = 'api-version-1';
  const operationId = 'api-op-1';
  db.prepare('INSERT INTO api_catalog (id, name, style) VALUES (?, ?, ?)')
    .run(catalogId, 'Test API', 'rest');
  db.prepare('INSERT INTO api_versions (id, catalog_id, version, spec_hash) VALUES (?, ?, ?, ?)')
    .run(versionId, catalogId, '1.0.0', 'sha256-testhash');
  db.prepare('INSERT INTO api_operations (id, version_id, method, path, summary) VALUES (?, ?, ?, ?, ?)')
    .run(operationId, versionId, 'GET', '/widgets', 'List widgets');

  return { users, api: { catalogId, versionId, operationId } };
}

/**
 * Log in through the real HTTP login endpoint and return the session cookie.
 *
 * @param {string|number} baseUrlOrPort - base URL or port of a running test server
 * @param {string} email
 * @param {string} password
 * @returns {Promise<string>} the `portalforge_session=...` cookie header value
 */
export async function loginAs(baseUrlOrPort, email, password) {
  const baseUrl = typeof baseUrlOrPort === 'number'
    ? `http://127.0.0.1:${baseUrlOrPort}`
    : baseUrlOrPort;
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`login failed for ${email}: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/portalforge_session=[^;]+/);
  if (!match) throw new Error('login response did not set a session cookie');
  return match[0];
}

/** Minimal valid 1x1 PNG (67 bytes). */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Create a tiny valid PNG test image in a temp directory.
 * @param {string} [dir] - directory to write into (created if missing)
 * @returns {Promise<{path: string, bytes: Buffer, mime: string}>}
 */
export async function makeTestImage(dir) {
  const targetDir = dir ?? (await mkdtemp(path.join(tmpdir(), 'pf-test-img-')));
  const filePath = path.join(targetDir, 'test-image.png');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(filePath, PNG_1X1);
  return { path: filePath, bytes: PNG_1X1, mime: 'image/png' };
}

/**
 * Create a tiny valid MP4 test video in a temp directory. The payload is a
 * minimal ftyp+free box skeleton (not a playable stream) — enough for
 * upload/size/content-type tests.
 * @param {string} [dir] - directory to write into (created if missing)
 * @returns {Promise<{path: string, bytes: Buffer, mime: string}>}
 */
export async function makeTestVideo(dir) {
  const targetDir = dir ?? (await mkdtemp(path.join(tmpdir(), 'pf-test-vid-')));
  const filePath = path.join(targetDir, 'test-video.mp4');
  const { writeFile } = await import('node:fs/promises');
  const bytes = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'ascii'),
    Buffer.from([0x00, 0x00, 0x02, 0x00]), Buffer.from('isomiso2', 'ascii'),
    Buffer.from([0x00, 0x00, 0x00, 0x08]), Buffer.from('free', 'ascii'),
  ]);
  await writeFile(filePath, bytes);
  return { path: filePath, bytes, mime: 'video/mp4' };
}

/**
 * Remove a temp directory created by makeTestImage/makeTestVideo.
 * @param {string} dir
 */
export async function cleanupTempDir(dir) {
  await rm(dir, { recursive: true, force: true });
}

export default {
  startTestServer,
  stopTestServer,
  seedTestDb,
  loginAs,
  makeTestImage,
  makeTestVideo,
  cleanupTempDir,
};
