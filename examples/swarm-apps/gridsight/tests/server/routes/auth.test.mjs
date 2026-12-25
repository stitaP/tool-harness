import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../../../src/http/router.mjs';
import { registerLoginRoute } from '../../../src/server/routes/auth.mjs';
import { openDatabase } from '../../../src/db/sqlite.mjs';
import { createAuthStore, hashPassword } from '../../../src/auth/auth.mjs';

test('registerLoginRoute mounts POST /api/login', () => {
  const db = openDatabase(':memory:');
  const store = createAuthStore(db);
  store.register('u@example.com', 'pass1234');
  const router = new Router();
  registerLoginRoute(router, store);
  assert.ok(router.routes.some((r) => r.method === 'POST' && r.path === '/api/login'));
});
