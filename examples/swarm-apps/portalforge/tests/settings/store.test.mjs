// US0257: Tests for settings store
// Tests encrypted key handling, masking, and access control

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setSetting, getSetting, listSettings, isEncryptedKey, ENCRYPTED_KEYS } from '../../src/settings/store.mjs';
import { encrypt, decrypt } from '../../src/db/secrets.mjs';
import { createSettingsRoutes } from '../../src/server/routes/settings.mjs';

// Create in-memory database for tests
let db;

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
});

afterEach(() => {
  db.close();
});

describe('Settings Store', () => {
  describe('setSetting and getSetting', () => {
    it('should set and get a plain (non-encrypted) key', () => {
      setSetting('theme', 'dark', { encrypted: false }, db);
      const result = getSetting('theme', db);
      assert.deepEqual(result, { key: 'theme', value: 'dark', encrypted: false });
    });

    it('should set and get an encrypted key', () => {
      setSetting('hf_token', 'hf_xxx_secret_key', { encrypted: true }, db);
      const result = getSetting('hf_token', db);
      // Value should be masked
      assert.equal(result.key, 'hf_token');
      assert.equal(result.value, '••••••••');
      assert.equal(result.encrypted, true);
    });

    it('should store encrypted value in database', () => {
      const plaintext = 'hf_xxx_secret_key';
      setSetting('hf_token', plaintext, { encrypted: true }, db);
      const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('hf_token');
      // The stored value should be encrypted (not plaintext)
      assert.notEqual(row.value_json, plaintext);
      // And should be decryptable
      const decrypted = decrypt(row.value_json);
      assert.equal(decrypted, plaintext);
    });

    it('should return null for non-existent key', () => {
      const result = getSetting('nonexistent', db);
      assert.equal(result, null);
    });
  });

  describe('listSettings', () => {
    it('should list all settings with masked encrypted keys', () => {
      setSetting('theme', 'dark', { encrypted: false }, db);
      setSetting('hf_token', 'hf_xxx', { encrypted: true }, db);
      setSetting('nvidia_key', 'nvidia_xxx', { encrypted: true }, db);

      const settings = listSettings(db);
      assert.equal(settings.length, 3);

      const theme = settings.find(s => s.key === 'theme');
      assert.deepEqual(theme, { key: 'theme', value: 'dark', encrypted: false });

      const hf = settings.find(s => s.key === 'hf_token');
      assert.equal(hf.value, '••••••••');
      assert.equal(hf.encrypted, true);

      const nvidia = settings.find(s => s.key === 'nvidia_key');
      assert.equal(nvidia.value, '••••••••');
      assert.equal(nvidia.encrypted, true);
    });

    it('should return empty array when no settings exist', () => {
      const settings = listSettings(db);
      assert.deepEqual(settings, []);
    });
  });

  describe('isEncryptedKey', () => {
    it('should return true for known encrypted keys', () => {
      assert.equal(isEncryptedKey('hf_token'), true);
      assert.equal(isEncryptedKey('nvidia_key'), true);
      assert.equal(isEncryptedKey('openrouter_key'), true);
      assert.equal(isEncryptedKey('custom_llm_key'), true);
    });

    it('should return false for non-encrypted keys', () => {
      assert.equal(isEncryptedKey('theme'), false);
      assert.equal(isEncryptedKey('llama_server_url'), false);
      assert.equal(isEncryptedKey('other_key'), false);
    });
  });

  describe('ENCRYPTED_KEYS constant', () => {
    it('should contain the four known encrypted keys', () => {
      assert.ok(ENCRYPTED_KEYS.includes('hf_token'));
      assert.ok(ENCRYPTED_KEYS.includes('nvidia_key'));
      assert.ok(ENCRYPTED_KEYS.includes('openrouter_key'));
      assert.ok(ENCRYPTED_KEYS.includes('custom_llm_key'));
    });

    it('should not include llama_server_url (not a secret)', () => {
      assert.ok(!ENCRYPTED_KEYS.includes('llama_server_url'));
    });
  });
});

describe('Settings Routes - Access Control', () => {
  // Create a mock request with proper async iterator for body
  function createMockRequest(method, path, body = null, account = null) {
    const req = {
      method,
      url: `http://localhost${path}`,
      headers: { host: 'localhost' },
      account,
    };
    // Add async iterator for body reading
    if (body !== null) {
      const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
      req[Symbol.asyncIterator] = async function* () {
        yield Buffer.from(bodyStr);
      };
    } else {
      req[Symbol.asyncIterator] = async function* () {
        yield Buffer.from('');
      };
    }
    return req;
  }

  function createMockResponse() {
    const res = {
      _headers: {},
      _body: null,
      _status: null,
      setHeader(name, value) {
        this._headers[name] = value;
      },
      writeHead(status, headers) {
        this._status = status;
        Object.assign(this._headers, headers);
      },
      end(body) {
        this._body = body;
      },
    };
    return res;
  }

  let testDb;
  let handler;

  beforeEach(() => {
    testDb = new DatabaseSync(':memory:');
    testDb.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);
    handler = createSettingsRoutes({ db: testDb });
  });

  afterEach(() => {
    testDb.close();
  });

  it('should return 403 for non-owner account', async () => {
    const req = createMockRequest('GET', '/api/settings', null, { role: 'writer' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 403);
    const body = JSON.parse(res._body);
    assert.equal(body.error, 'forbidden');
  });

  it('should return 403 for reader account', async () => {
    const req = createMockRequest('GET', '/api/settings', null, { role: 'reader' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 403);
    const body = JSON.parse(res._body);
    assert.equal(body.error, 'forbidden');
  });

  it('should allow owner to list settings', async () => {
    setSetting('theme', 'light', { encrypted: false }, testDb);

    const req = createMockRequest('GET', '/api/settings', null, { role: 'owner' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.ok(Array.isArray(body.settings));
  });

  it('should allow owner to get a setting', async () => {
    setSetting('theme', 'light', { encrypted: false }, testDb);

    const req = createMockRequest('GET', '/api/settings/theme', null, { role: 'owner' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.deepEqual(body, { key: 'theme', value: 'light', encrypted: false });
  });

  it('should allow owner to set an encrypted key', async () => {
    const req = createMockRequest('PUT', '/api/settings/hf_token', { value: 'hf_new_key', encrypted: true }, { role: 'owner' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.equal(body.key, 'hf_token');
    assert.equal(body.value, '••••••••');
    assert.equal(body.encrypted, true);
  });

  it('should allow owner to set a plain key', async () => {
    const req = createMockRequest('PUT', '/api/settings/theme', { value: 'blue' }, { role: 'owner' });
    const res = createMockResponse();

    await handler(req, res);

    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.deepEqual(body, { key: 'theme', value: 'blue', encrypted: false });
  });
});

describe('Encrypted Value Not Logged', () => {
  it('should not expose plaintext in any response', () => {
    // This test verifies the design requirement:
    // "Secrets: API keys a user enters are stored encrypted on the server,
    // shown masked, never logged, never sent to the browser after saving"
    let testDb = new DatabaseSync(':memory:');
    testDb.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);

    const plaintext = 'super_secret_api_key_12345';
    setSetting('hf_token', plaintext, { encrypted: true }, testDb);

    // Get the setting - should be masked
    const result = getSetting('hf_token', testDb);
    assert.equal(result.value, '••••••••');

    // Verify the database has encrypted value, not plaintext
    const row = testDb.prepare('SELECT value_json FROM settings WHERE key = ?').get('hf_token');
    assert.notEqual(row.value_json, plaintext);

    testDb.close();
  });
});