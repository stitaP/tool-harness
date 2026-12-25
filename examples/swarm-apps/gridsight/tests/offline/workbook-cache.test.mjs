import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// Minimal IndexedDB implementation with asynchronous requests and transactions.
// It exercises the native API contract used by the browser module in Node.
class FakeIndexedDB {
  constructor() {
    this.databases = new Map();
  }

  open(name, version) {
    const request = {};
    queueMicrotask(() => {
      let db = this.databases.get(name);
      const isNew = !db;
      if (isNew) {
        const stores = new Map();
        db = {
          version,
          stores,
          objectStoreNames: { contains: (store) => stores.has(store) },
          createObjectStore(store) {
            stores.set(store, new Map());
            return this.transaction(store, 'readwrite').objectStore(store);
          },
          transaction(store) {
            const operations = [];
            const transaction = {
              objectStore() {
                const operation = (method, ...args) => {
                  const request = {};
                  operations.push({ request, run: () => stores.get(store)[method](...args) });
                  return request;
                };
                return {
                  get: (key) => operation('get', key),
                  put: (value, key) => operation('set', key, value),
                  delete: (key) => operation('delete', key),
                };
              },
            };
            queueMicrotask(() => {
              try {
                for (const { request, run } of operations) {
                  request.result = run();
                  request.onsuccess?.();
                }
                transaction.oncomplete?.();
              } catch (error) {
                transaction.error = error;
                transaction.onerror?.();
              }
            });
            return transaction;
          },
          close() {},
        };
        this.databases.set(name, db);
      }
      request.result = db;
      if (isNew) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

globalThis.indexedDB = new FakeIndexedDB();
const {
  MAX_WORKBOOK_SIZE,
  clearWorkbook,
  getWorkbook,
  saveWorkbook,
} = await import('../../src/offline/workbook-cache.mjs');

test('saveWorkbook then getWorkbook returns identical data', async () => {
  const workbook = {
    id: 'book-round-trip',
    sheets: [{ name: 'Sheet1', data: [{ cell: 'A1', value: 'offline ✓' }] }],
    activeSheetIndex: 0,
  };
  await saveWorkbook(workbook.id, workbook);
  assert.deepEqual(await getWorkbook(workbook.id), workbook);
});

test('multiple saves overwrite the previous workbook', async () => {
  const first = { sheets: [{ name: 'Old', data: [] }], activeSheetIndex: 0 };
  const latest = { sheets: [{ name: 'Latest', data: [{ cell: 'B2', value: 42 }] }], activeSheetIndex: 0 };
  await saveWorkbook('book-overwrite', first);
  await saveWorkbook('book-overwrite', latest);
  assert.deepEqual(await getWorkbook('book-overwrite'), latest);
});

test('clearWorkbook removes only the requested cached workbook', async () => {
  await saveWorkbook('book-clear', { sheets: [] });
  await saveWorkbook('book-keep', { sheets: [] });
  await clearWorkbook('book-clear');
  assert.equal(await getWorkbook('book-clear'), undefined);
  assert.deepEqual(await getWorkbook('book-keep'), { sheets: [] });
});

test('saveWorkbook rejects oversized data with QuotaExceededError', async () => {
  const oversized = { payload: 'x'.repeat(MAX_WORKBOOK_SIZE + 1) };
  await assert.rejects(saveWorkbook('book-too-large', oversized), (error) => {
    assert.equal(error.name, 'QuotaExceededError');
    return true;
  });
  assert.equal(await getWorkbook('book-too-large'), undefined);
});

test('grid app caches the workbook immediately after loading it', async () => {
  const source = await readFile(new URL('../../public/js/components/spreadsheet.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ saveWorkbook as cacheWorkbook \} from '..\/..\/..\/src\/offline\/workbook-cache\.mjs'/);
  const loadStart = source.indexOf('async loadWorkbook(file)');
  const loadEnd = source.indexOf('saveWorkbook()', loadStart);
  const loadHandler = source.slice(loadStart, loadEnd);
  assert.ok(loadStart >= 0 && loadEnd > loadStart, 'loadWorkbook handler exists');
  assert.match(loadHandler, /const data = JSON\.parse\(text\)/);
  assert.match(loadHandler, /cacheWorkbook\(workbookId, data\)/);
});
