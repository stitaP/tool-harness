// US0316: Quantization filter setting and model deletion support.
// The "Show quantizations below Q4_K_M" toggle is persisted in the shared
// encrypted settings store (settings table, AES-256-GCM via src/crypto/keys.mjs).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openDatabase, getDb } from '../db/database.mjs';
import { setSetting, getSettingRaw } from './store.mjs';
import { encryptKey, decryptKey } from '../crypto/keys.mjs';
import { searchModels } from '../ai/hf-search.mjs';
import { deleteModelById } from '../ai/model-download.mjs';
import { createTable, insert, get as getModel } from '../db/ai-models.mjs';

const SETTINGS_KEY = 'ai_show_quantizations_below_q4km';
const DEFAULT_THRESHOLD = 'Q4_K_M';
const LOWEST_THRESHOLD = 'Q2_K';

/**
 * Get the quantization threshold setting.
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {boolean} true when quantizations below Q4_K_M should be shown
 */
export function getQuantizationThreshold(db = getDb()) {
  const raw = getSettingRaw(SETTINGS_KEY, db);
  if (raw === null || raw === undefined || raw === '') return false; // default: hide below Q4_K_M
  try {
    return decryptKey(String(raw)) === 'true';
  } catch {
    return false;
  }
}

/**
 * Set the quantization threshold setting (encrypted at rest).
 * @param {boolean} showBelow - true to show quantizations below Q4_K_M
 * @param {import('node:sqlite').DatabaseSync} [db]
 */
export function setQuantizationThreshold(showBelow, db = getDb()) {
  setSetting(SETTINGS_KEY, encryptKey(String(Boolean(showBelow))), {}, db);
}

/**
 * Get the quantization filter string used as the default for HF search.
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {string} 'Q2_K' when low quantizations are shown, else 'Q4_K_M'
 */
export function getQuantizationFilter(db = getDb()) {
  return getQuantizationThreshold(db) ? LOWEST_THRESHOLD : DEFAULT_THRESHOLD;
}

export default {
  getQuantizationThreshold,
  setQuantizationThreshold,
  getQuantizationFilter,
  SETTINGS_KEY,
  DEFAULT_THRESHOLD,
};

// ---------------------------------------------------------------------------
// Tests (run with: node --test src/settings/ai-settings.mjs)
// ---------------------------------------------------------------------------

describe('US0316 ai-settings', () => {
  test('getQuantizationThreshold returns false by default on a fresh database', () => {
    const db = openDatabase(':memory:');
    try {
      assert.equal(getQuantizationThreshold(db), false);
    } finally {
      db.close();
    }
  });

  test('setQuantizationThreshold(true) then getQuantizationThreshold() returns true', () => {
    const db = openDatabase(':memory:');
    try {
      setQuantizationThreshold(true, db);
      assert.equal(getQuantizationThreshold(db), true);
    } finally {
      db.close();
    }
  });

  test('setQuantizationThreshold(false) after true returns false (toggle updates)', () => {
    const db = openDatabase(':memory:');
    try {
      setQuantizationThreshold(true, db);
      setQuantizationThreshold(false, db);
      assert.equal(getQuantizationThreshold(db), false);
    } finally {
      db.close();
    }
  });

  test('the stored value is encrypted at rest, not plaintext', () => {
    const db = openDatabase(':memory:');
    try {
      setQuantizationThreshold(true, db);
      const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(SETTINGS_KEY);
      assert.ok(row, 'setting row must exist');
      const stored = JSON.parse(row.value_json);
      assert.notEqual(stored, 'true', 'value must not be stored as plaintext');
      assert.match(stored, /^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/, 'value must be iv:tag:ciphertext hex');
      assert.equal(decryptKey(stored), 'true');
    } finally {
      db.close();
    }
  });

  test('toggle persists across database reopen (survives reload)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'us0316-settings-'));
    try {
      const dbPath = join(dir, 'settings.sqlite');
      const db1 = openDatabase(dbPath);
      setQuantizationThreshold(true, db1);
      db1.close();
      const db2 = openDatabase(dbPath);
      try {
        assert.equal(getQuantizationThreshold(db2), true);
      } finally {
        db2.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('getQuantizationFilter returns Q2_K when enabled and Q4_K_M when disabled', () => {
    const db = openDatabase(':memory:');
    try {
      assert.equal(getQuantizationFilter(db), 'Q4_K_M');
      setQuantizationThreshold(true, db);
      assert.equal(getQuantizationFilter(db), 'Q2_K');
      setQuantizationThreshold(false, db);
      assert.equal(getQuantizationFilter(db), 'Q4_K_M');
    } finally {
      db.close();
    }
  });

  test('HF search with threshold=false excludes Q2_K/Q3_K, with true includes them', async () => {
    const db = openDatabase(':memory:');
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const urlStr = String(url);
      if (urlStr.startsWith('https://huggingface.co/api/models') && !urlStr.includes('/tree')) {
        return { ok: true, json: async () => [{ id: 'TheBloke/Test-GGUF' }] };
      }
      if (urlStr.includes('/tree')) {
        return {
          ok: true,
          json: async () => [
            { rfilename: 'test.Q2_K.gguf', size: 2000000000 },
            { rfilename: 'test.Q3_K.gguf', size: 3000000000 },
            { rfilename: 'test.Q4_K_M.gguf', size: 4000000000 },
            { rfilename: 'test.Q6_K.gguf', size: 6000000000 },
          ],
        };
      }
      throw new Error('unexpected fetch ' + urlStr);
    };
    try {
      // Default (threshold=false): only Q4_K_M and above
      setQuantizationThreshold(false, db);
      const strict = await searchModels('', { quantizationFilter: getQuantizationFilter(db), limit: 50 });
      const strictQuants = strict.results.map((r) => r.quantization).sort();
      assert.deepEqual(strictQuants, ['Q4_K_M', 'Q6_K']);

      // threshold=true: Q2_K and Q3_K are included
      setQuantizationThreshold(true, db);
      const loose = await searchModels('', { quantizationFilter: getQuantizationFilter(db), limit: 50 });
      const looseQuants = loose.results.map((r) => r.quantization).sort();
      assert.deepEqual(looseQuants, ['Q2_K', 'Q3_K', 'Q4_K_M', 'Q6_K']);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  test('deleteModelById removes the model file and the database row', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'us0316-models-'));
    try {
      const db = openDatabase(':memory:');
      try {
        createTable(db);
        const filePath = join(dir, 'test-model.Q4_K_M.gguf');
        await writeFile(filePath, 'fake-gguf-bytes');
        insert(db, {
          id: 'model-test1',
          repo: 'TheBloke/Test-GGUF',
          filename: 'test-model.Q4_K_M.gguf',
          path: filePath,
          size: 16,
          quantization: 'Q4_K_M',
          sha256: 'abc123',
        });
        assert.ok(getModel(db, 'model-test1'), 'row must exist before delete');

        const deleted = await deleteModelById('model-test1', db);
        assert.equal(deleted, true);
        assert.equal(getModel(db, 'model-test1'), null, 'DB row must be gone');
        await assert.rejects(stat(filePath), /ENOENT/, 'model file must be removed from disk');
        // Deleting again reports not-found
        assert.equal(await deleteModelById('model-test1', db), false);
      } finally {
        db.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
