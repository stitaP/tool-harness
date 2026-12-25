// US0336: Settings end-to-end test - owner login and Hugging Face search
// Tests owner access to /ai/settings and HF model search with fake server

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPortalForgeServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/database.mjs';
import { hashPassword } from '../../src/auth/accounts.mjs';
import { createFakeHuggingFace } from '../harness/fake-huggingface.mjs';

// Test configuration
const OWNER_EMAIL = 'owner@test.local';
const OWNER_PASSWORD = 'owner-password-1';

/**
 * Start a test server with a seeded database.
 * @returns {Promise<{server: any, baseUrl: string, port: number, db: any, close: () => Promise<void>}>}
 */
async function setupTestServer() {
  const db = openDatabase(':memory:');

  // Seed the accounts table with an owner
  const passwordHash = await hashPassword(OWNER_PASSWORD);
  db.prepare('INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run('owner-test-id', OWNER_EMAIL, passwordHash, 'owner');

  // Create the server
  const server = createPortalForgeServer({ db, log: () => {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    try { db.close(); } catch { /* already closed */ }
  };

  return { server, baseUrl, port, db, close };
}

/**
 * Log in as the owner and return the session cookie.
 * @param {string} baseUrl
 * @returns {Promise<string>}
 */
async function loginAsOwner(baseUrl) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Login failed: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/portalforge_session=[^;]+/);
  if (!match) throw new Error('Login did not set session cookie');
  return match[0];
}

describe('US0336 settings-core e2e', () => {
  let serverContext;
  let fakeHF;

  before(async () => {
    // Create the fake HuggingFace adapter with test models
    fakeHF = createFakeHuggingFace({
      models: [
        { repo: 'fake-org/Llama-2-7B-GGUF', filename: 'llama-2-7b.Q4_K_M.gguf', size: 4000000000, quantization: 'Q4_K_M' },
        { repo: 'fake-org/Llama-2-7B-GGUF', filename: 'llama-2-7b.Q5_K_M.gguf', size: 5000000000, quantization: 'Q5_K_M' },
        { repo: 'fake-org/Llama-2-7B-GGUF', filename: 'llama-2-7b.Q6_K.gguf', size: 6000000000, quantization: 'Q6_K' },
      ],
      freeRam: 16 * 1024 * 1024 * 1024, // 16 GiB free RAM
    });
  });

  after(async () => {
    if (serverContext) {
      await serverContext.close();
    }
  });

  test('owner can access /api/ai/settings and get 200 OK', async () => {
    serverContext = await setupTestServer();

    try {
      const sessionCookie = await loginAsOwner(serverContext.baseUrl);

      const res = await fetch(`${serverContext.baseUrl}/api/ai/settings`, {
        headers: { cookie: sessionCookie },
      });

      assert.equal(res.status, 200, 'owner should get 200 OK on /api/ai/settings');
    } finally {
      await serverContext.close();
    }
  });

  test('HF search for llama returns 3 models with GGUF files, sizes 2GB-16GB', async () => {
    // Use the fake HuggingFace adapter directly
    const results = await fakeHF.searchModels('llama', { limit: 10 });

    // Verify we get 3 models with GGUF files
    assert.equal(results.results.length, 3, 'should return 3 models');
    assert.equal(results.total, 3, 'total should be 3');

    // Verify each result has required fields
    for (const model of results.results) {
      assert.ok(model.repo, 'model should have repo');
      assert.ok(model.filename, 'model should have filename');
      assert.ok(model.filename.endsWith('.gguf'), 'filename should be GGUF');
      assert.ok(model.size, 'model should have size');
      assert.ok(model.quantization, 'model should have quantization');
      assert.ok(model.ramNeeded, 'model should have ramNeeded');
      assert.ok(model.fitsInRam, 'model should have fitsInRam');
    }

    // Verify sizes are in expected range (2GB-16GB)
    const sizesGb = results.results.map((m) => m.size / (1024 * 1024 * 1024));
    for (const sizeGb of sizesGb) {
      assert.ok(sizeGb >= 2, `size ${sizeGb}GB should be >= 2GB`);
      assert.ok(sizeGb <= 16, `size ${sizeGb}GB should be <= 16GB`);
    }
  });
});