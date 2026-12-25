// Browser-side cache for the last opened workbook (US0083).
// TODO_OWNER: confirm the database/store names and maximum workbook size.
export const DB_NAME = 'gridsight-offline';
export const STORE_NAME = 'workbooks';
export const MAX_WORKBOOK_SIZE = 10 * 1024 * 1024;
const DB_VERSION = 1;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Open (and on first use create) the workbook object store. */
export function openDB() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('IndexedDB is not available in this environment'));
  }
  const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME);
    }
  };
  return requestResult(request);
}

function workbookBytes(data) {
  const json = JSON.stringify(data);
  if (json === undefined) throw new TypeError('Workbook data must be JSON serializable');
  return new TextEncoder().encode(json).byteLength;
}

/** Save or replace one workbook. The stored value is the workbook JSON itself. */
export async function saveWorkbook(id, data) {
  if (workbookBytes(data) > MAX_WORKBOOK_SIZE) {
    throw new DOMException('Workbook exceeds the offline cache size limit', 'QuotaExceededError');
  }
  const db = await openDB();
  try {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(data, id);
    await transactionDone(transaction);
  } finally {
    db.close();
  }
}

/** Return the last saved workbook for id, or undefined when it is not cached. */
export async function getWorkbook(id) {
  const db = await openDB();
  try {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const completed = transactionDone(transaction);
    const result = await requestResult(transaction.objectStore(STORE_NAME).get(id));
    await completed;
    return result;
  } finally {
    db.close();
  }
}

/** Remove one cached workbook. */
export async function clearWorkbook(id) {
  const db = await openDB();
  try {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    await transactionDone(transaction);
  } finally {
    db.close();
  }
}
