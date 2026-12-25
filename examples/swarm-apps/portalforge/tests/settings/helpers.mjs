import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase } from '../../src/db/database.mjs';
import { applyApiKeysMigration } from '../../src/auth/api-keys.mjs';
import { createAccounts } from '../../src/auth/accounts.mjs';
import { createSettingsRoutes } from '../../src/settings/routes.mjs';

export function createTestContext() {
  const db = openDatabase(':memory:');
  applyApiKeysMigration(db);
  db.exec(readFileSync(resolve('migrations/004_rate_limit_plans.sql'), 'utf8'));
  const store = createAccounts(db);
  const owner = store.signup('owner@example.com', 'secret1');
  const reader = store.signup('reader@example.com', 'secret1');
  const ownerSession = store.createSession(owner.id);
  const readerSession = store.createSession(reader.id);
  const handler = createSettingsRoutes({ db, store });
  return { db, store, owner, reader, ownerSession, readerSession, handler };
}

export async function call(handler, { method = 'GET', path = '/settings', token, body } = {}) {
  const req = {
    method,
    url: path,
    headers: { host: 'localhost', ...(token ? { cookie: `portalforge_session=${token}` } : {}) },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  };
  const res = {
    status: null,
    headers: {},
    body: '',
    writeHead(status, headers = {}) { this.status = status; Object.assign(this.headers, headers); },
    end(chunk = '') { this.body += chunk; },
  };
  await handler(req, res);
  // The middleware chain invokes the asynchronous handler without returning it.
  for (let i = 0; i < 20 && res.status === null; i++) await new Promise((resolve) => setImmediate(resolve));
  const contentType = res.headers['content-type'] ?? '';
  return { ...res, json: contentType.includes('json') ? JSON.parse(res.body) : null };
}
