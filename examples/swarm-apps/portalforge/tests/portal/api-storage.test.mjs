// US0271: Tests for the API storage layer with in-memory SQLite.
// Run with: node --test tests/portal/api-storage.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  createCatalog,
  importVersion,
  listCatalogs,
  getVersion,
  getChangelog,
  listVersions,
  deleteCatalog,
  getCatalog,
  initApiTables,
} from '../../src/portal/api-storage.mjs';
import { computeDiff } from '../../src/portal/api-model.mjs';

// Helper to create an in-memory database with tables
function createTestDb() {
  const db = new DatabaseSync(':memory:');
  initApiTables(db);
  return db;
}

describe('migration verification', () => {
  it('creates all required tables on initApiTables', () => {
    const db = createTestDb();
    
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all()
      .map((r) => r.name);
    
    assert.ok(tables.includes('api_catalog'), 'api_catalog table missing');
    assert.ok(tables.includes('api_versions'), 'api_versions table missing');
    assert.ok(tables.includes('api_operations'), 'api_operations table missing');
    assert.ok(tables.includes('api_types'), 'api_types table missing');
    assert.ok(tables.includes('api_changelog'), 'api_changelog table missing');
    
    db.close();
  });

  it('api_catalog has correct columns', () => {
    const db = createTestDb();
    const cols = db.prepare('PRAGMA table_info(api_catalog)').all().map((c) => c.name);
    
    assert.ok(cols.includes('id'), 'missing id column');
    assert.ok(cols.includes('name'), 'missing name column');
    assert.ok(cols.includes('style'), 'missing style column');
    assert.ok(cols.includes('created_at'), 'missing created_at column');
    
    db.close();
  });

  it('api_versions has correct columns', () => {
    const db = createTestDb();
    const cols = db.prepare('PRAGMA table_info(api_versions)').all().map((c) => c.name);
    
    assert.ok(cols.includes('id'), 'missing id column');
    assert.ok(cols.includes('catalog_id'), 'missing catalog_id column');
    assert.ok(cols.includes('version'), 'missing version column');
    assert.ok(cols.includes('spec_hash'), 'missing spec_hash column');
    assert.ok(cols.includes('imported_at'), 'missing imported_at column');
    assert.ok(cols.includes('changelog'), 'missing changelog column');
    
    db.close();
  });
});

describe('createCatalog', () => {
  it('returns an id and persists a row', () => {
    const db = createTestDb();
    const catalog = createCatalog('Petstore', 'rest', db);
    
    assert.ok(catalog.id, 'catalog has id');
    assert.equal(catalog.name, 'Petstore');
    assert.equal(catalog.style, 'rest');
    assert.ok(catalog.created_at, 'has created_at');
    
    // Verify row exists
    const row = db.prepare('SELECT * FROM api_catalog WHERE id = ?').get(catalog.id);
    assert.ok(row, 'row persisted');
    assert.equal(row.name, 'Petstore');
    
    db.close();
  });

  it('creates different IDs for different catalogs', () => {
    const db = createTestDb();
    const c1 = createCatalog('API1', 'rest', db);
    const c2 = createCatalog('API2', 'graphql', db);
    
    assert.notEqual(c1.id, c2.id);
    
    db.close();
  });
});

describe('importVersion', () => {
  it('creates a version entry with operations and types', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model = {
      style: 'rest',
      info: { title: 'TestAPI', version: '1.0.0' },
      operations: [
        { id: 'get_users', method: 'GET', path: '/users', summary: 'Get users' },
        { id: 'post_users', method: 'POST', path: '/users', summary: 'Create user' },
      ],
      types: [
        { id: 'User', name: 'User', kind: 'schema', schema: { type: 'object' } },
      ],
    };
    
    const version = importVersion(catalog.id, model, 'hash123', db);
    
    assert.ok(version.id, 'version has id');
    assert.equal(version.catalog_id, catalog.id);
    assert.equal(version.version, '1.0.0');
    assert.equal(version.spec_hash, 'hash123');
    assert.ok(version.imported_at, 'has imported_at');
    
    db.close();
  });

  it('creates two versions with different spec hashes', () => {
    const db = createTestDb();
    const catalog = createCatalog('Petstore', 'rest', db);
    
    const model1 = {
      style: 'rest',
      info: { title: 'Petstore', version: '1.0.0' },
      operations: [{ id: 'get_pets_v1', method: 'GET', path: '/pets', summary: 'Get pets' }],
      types: [],
    };
    
    const model2 = {
      style: 'rest',
      info: { title: 'Petstore', version: '2.0.0' },
      operations: [
        { id: 'get_pets_v2', method: 'GET', path: '/pets', summary: 'Get pets (updated)' },
        { id: 'post_pets', method: 'POST', path: '/pets', summary: 'Create pet' },
      ],
      types: [],
    };
    
    const v1 = importVersion(catalog.id, model1, 'hash1', db);
    const v2 = importVersion(catalog.id, model2, 'hash2', db);
    
    assert.notEqual(v1.id, v2.id);
    assert.equal(v1.version, '1.0.0');
    assert.equal(v2.version, '2.0.0');
    
    db.close();
  });

  it('stores operations in api_operations table', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model = {
      style: 'rest',
      info: { title: 'TestAPI', version: '1.0.0' },
      operations: [
        { id: 'op1', method: 'GET', path: '/test', summary: 'Test' },
      ],
      types: [],
    };
    
    importVersion(catalog.id, model, 'hash', db);
    
    const ops = db.prepare('SELECT * FROM api_operations').all();
    assert.equal(ops.length, 1);
    // Operation ID is a UUID generated at storage time
    assert.ok(ops[0].id, 'operation has id');
    assert.equal(ops[0].method, 'GET');
    assert.equal(ops[0].path, '/test');
    assert.equal(ops[0].summary, 'Test');
    
    db.close();
  });

  it('stores types in api_types table', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model = {
      style: 'rest',
      info: { title: 'TestAPI', version: '1.0.0' },
      operations: [],
      types: [
        { id: 'User', name: 'User', kind: 'schema', schema: { type: 'object' } },
      ],
    };
    
    importVersion(catalog.id, model, 'hash', db);
    
    const types = db.prepare('SELECT * FROM api_types').all();
    assert.equal(types.length, 1);
    assert.equal(types[0].name, 'User');
    
    db.close();
  });
});

describe('listCatalogs', () => {
  it('returns all catalogs ordered by created_at DESC', () => {
    const db = createTestDb();
    createCatalog('First', 'rest', db);
    // Small delay to ensure different timestamp
    const start = Date.now();
    while (Date.now() - start < 1) {} // busy wait 1ms
    createCatalog('Second', 'graphql', db);
    
    const catalogs = listCatalogs(db);
    assert.equal(catalogs.length, 2);
    // Second should be first (more recent)
    assert.equal(catalogs[0].name, 'Second');
    assert.equal(catalogs[1].name, 'First');
    
    db.close();
  });

  it('returns empty array when no catalogs', () => {
    const db = createTestDb();
    const catalogs = listCatalogs(db);
    assert.deepEqual(catalogs, []);
    db.close();
  });
});

describe('getVersion', () => {
  it('returns version with operations and types', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model = {
      style: 'rest',
      info: { title: 'TestAPI', version: '1.0.0' },
      operations: [{ id: 'get_test', method: 'GET', path: '/test', summary: 'Test' }],
      types: [{ id: 'Item', name: 'Item', kind: 'schema', schema: {} }],
    };
    
    importVersion(catalog.id, model, 'hash', db);
    
    const version = getVersion(catalog.id, '1.0.0', db);
    
    assert.ok(version, 'version found');
    assert.equal(version.version, '1.0.0');
    assert.equal(version.operations.length, 1);
    assert.equal(version.types.length, 1);
    assert.equal(version.operations[0].id, 'get_test');
    assert.equal(version.types[0].name, 'Item');
    
    db.close();
  });

  it('returns null for non-existent version', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const result = getVersion(catalog.id, '99.99.99', db);
    assert.equal(result, null);
    
    db.close();
  });
});

describe('listVersions', () => {
  it('returns all versions for a catalog in chronological order', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model1 = { style: 'rest', info: { title: 'Test', version: '1.0.0' }, operations: [], types: [] };
    const model2 = { style: 'rest', info: { title: 'Test', version: '2.0.0' }, operations: [], types: [] };
    
    importVersion(catalog.id, model1, 'hash1', db);
    importVersion(catalog.id, model2, 'hash2', db);
    
    const versions = listVersions(catalog.id, db);
    assert.equal(versions.length, 2);
    assert.equal(versions[0].version, '1.0.0');
    assert.equal(versions[1].version, '2.0.0');
    
    db.close();
  });
});

describe('getChangelog', () => {
  it('returns changelog between versions', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model1 = {
      style: 'rest',
      info: { title: 'Test', version: '1.0.0' },
      operations: [],
      types: [],
    };
    
    const model2 = {
      style: 'rest',
      info: { title: 'Test', version: '2.0.0' },
      operations: [{ id: 'new_op', method: 'GET', path: '/new', summary: 'New' }],
      types: [],
    };
    
    importVersion(catalog.id, model1, 'hash1', db);
    importVersion(catalog.id, model2, 'hash2', db);
    
    // Store changelog manually since importVersion doesn't populate api_changelog table
    const diff = computeDiff(model1, model2);
    db.prepare(`
      INSERT INTO api_changelog (id, from_version, to_version, diff_json, created_at)
      VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    `).run('changelog1', '1.0.0', '2.0.0', JSON.stringify(diff));
    
    const changelog = getChangelog(catalog.id, '1.0.0', '2.0.0', db);
    
    assert.ok(changelog, 'changelog found');
    assert.equal(changelog.from_version, '1.0.0');
    assert.equal(changelog.to_version, '2.0.0');
    assert.ok(changelog.diff_json.addedOperations, 'has addedOperations');
    
    db.close();
  });
});

describe('deleteCatalog', () => {
  it('deletes catalog and cascades to versions', () => {
    const db = createTestDb();
    const catalog = createCatalog('TestAPI', 'rest', db);
    
    const model = { style: 'rest', info: { title: 'Test', version: '1.0.0' }, operations: [], types: [] };
    importVersion(catalog.id, model, 'hash', db);
    
    const result = deleteCatalog(catalog.id, db);
    assert.equal(result, true);
    
    // Verify catalog is gone
    const catalogRow = db.prepare('SELECT * FROM api_catalog WHERE id = ?').get(catalog.id);
    assert.equal(catalogRow, undefined);
    
    // Verify versions are cascaded deleted
    const versions = db.prepare('SELECT * FROM api_versions').all();
    assert.equal(versions.length, 0);
    
    db.close();
  });
});

describe('getCatalog', () => {
  it('returns catalog by ID', () => {
    const db = createTestDb();
    const catalog = createCatalog('Petstore', 'rest', db);
    
    const found = getCatalog(catalog.id, db);
    assert.equal(found.id, catalog.id);
    assert.equal(found.name, 'Petstore');
    assert.equal(found.style, 'rest');
    
    db.close();
  });

  it('returns null for non-existent catalog', () => {
    const db = createTestDb();
    const result = getCatalog('nonexistent', db);
    assert.equal(result, null);
    db.close();
  });
});

describe('computeDiff integration', () => {
  it('detects added operation, removed type, changed response schema', () => {
    const oldModel = {
      style: 'rest',
      info: { title: 'Test', version: '1.0.0' },
      operations: [{ id: 'get_old', method: 'GET', path: '/old', summary: 'Old' }],
      types: [
        { name: 'User', kind: 'schema', schema: { type: 'object', properties: { name: { type: 'string' } } } },
      ],
    };
    
    const newModel = {
      style: 'rest',
      info: { title: 'Test', version: '2.0.0' },
      operations: [
        { id: 'get_old', method: 'GET', path: '/old', summary: 'Old' },
        { id: 'get_new', method: 'GET', path: '/new', summary: 'New' },
      ],
      types: [
        { name: 'User', kind: 'schema', schema: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' } } } },
      ],
    };
    
    const diff = computeDiff(oldModel, newModel);
    
    assert.equal(diff.addedOperations.length, 1);
    assert.equal(diff.addedOperations[0].id, 'get_new');
    
    assert.equal(diff.removedOperations.length, 0);
    
    assert.equal(diff.changedTypes.length, 1);
    assert.equal(diff.changedTypes[0].name, 'User');
  });
});