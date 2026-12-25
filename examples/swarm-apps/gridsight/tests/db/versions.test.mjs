// Unit tests for VersionManager (US0019).
// Tests the workbook version history functionality.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../src/db/sqlite.mjs';
import { VersionManager, createVersionManager } from '../../src/db/versions.mjs';

let dir;
let dbPath;
let db;
let versionManager;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'gridsight-versions-test-'));
  dbPath = join(dir, 'test.db');
  db = openDatabase(dbPath);
  versionManager = createVersionManager(db);
});

after(() => {
  db?.close();
  rmSync(dir, { recursive: true, force: true });
});

// Helper to create a test workbook
function createTestWorkbook(db, id = 'wb-test') {
  db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Test Workbook');
  return id;
}

// Helper to create sample workbook data
function createWorkbookData(sheets = []) {
  return {
    sheets: sheets.length > 0 ? sheets : [
      {
        id: 'sh-1',
        name: 'Sheet1',
        position: 0,
        cells: [
          { id: 'c-1', row: 0, col: 0, value: 'Hello', formula: null },
          { id: 'c-2', row: 0, col: 1, value: '42', formula: null },
          { id: 'c-3', row: 1, col: 0, value: null, formula: '=A1&B1' },
        ],
      },
    ],
    metadata: { created: new Date().toISOString() },
  };
}

describe('VersionManager', () => {
  // Clean up before each test
  function cleanTables() {
    db.prepare('DELETE FROM workbook_versions').run();
    db.prepare('DELETE FROM workbooks').run();
  }

  before(cleanTables);

  describe('saveVersion', () => {
    test('creates first version for a workbook', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      const version = versionManager.saveVersion(workbookId, data, 'Initial version');

      assert.equal(version.workbook_id, workbookId);
      assert.equal(version.version_num, 1);
      assert.equal(version.message, 'Initial version');
      assert.ok(version.id);
      assert.ok(version.created_at);
    });

    test('increments version number on each save', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'v1');
      const v2 = versionManager.saveVersion(workbookId, data, 'v2');
      const v3 = versionManager.saveVersion(workbookId, data, 'v3');

      assert.equal(v2.version_num, 2);
      assert.equal(v3.version_num, 3);
    });

    test('saves complete workbook data including formulas', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'With formulas');

      const saved = versionManager.getVersion(workbookId, 1);
      assert.ok(saved);
      assert.ok(saved.data_json);
      assert.equal(saved.data_json.sheets.length, 1);
      assert.equal(saved.data_json.sheets[0].cells.length, 3);
      const formulaCell = saved.data_json.sheets[0].cells.find(c => c.formula);
      assert.ok(formulaCell);
      assert.equal(formulaCell.formula, '=A1&B1');
    });

    test('works with empty message', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      const version = versionManager.saveVersion(workbookId, data);

      assert.equal(version.message, '');
    });
  });

  describe('listVersions', () => {
    test('returns versions in descending order (newest first)', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'v1');
      versionManager.saveVersion(workbookId, data, 'v2');
      versionManager.saveVersion(workbookId, data, 'v3');

      const versions = versionManager.listVersions(workbookId);

      assert.equal(versions.length, 3);
      assert.equal(versions[0].version_num, 3);
      assert.equal(versions[1].version_num, 2);
      assert.equal(versions[2].version_num, 1);
    });

    test('supports pagination with limit and offset', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      for (let i = 1; i <= 5; i++) {
        versionManager.saveVersion(workbookId, data, `v${i}`);
      }

      const page1 = versionManager.listVersions(workbookId, { limit: 2, offset: 0 });
      const page2 = versionManager.listVersions(workbookId, { limit: 2, offset: 2 });
      const page3 = versionManager.listVersions(workbookId, { limit: 2, offset: 4 });

      assert.equal(page1.length, 2);
      assert.equal(page1[0].version_num, 5);
      assert.equal(page1[1].version_num, 4);

      assert.equal(page2.length, 2);
      assert.equal(page2[0].version_num, 3);
      assert.equal(page2[1].version_num, 2);

      assert.equal(page3.length, 1);
      assert.equal(page3[0].version_num, 1);
    });

    test('does not include data_json in list', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'v1');

      const versions = versionManager.listVersions(workbookId);
      assert.ok(!versions[0].data_json);
      assert.ok(versions[0].message);
      assert.ok(versions[0].created_at);
    });

    test('returns empty array for workbook with no versions', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const versions = versionManager.listVersions(workbookId);
      assert.deepEqual(versions, []);
    });
  });

  describe('getVersion', () => {
    test('returns version with parsed data_json', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'Test version');

      const version = versionManager.getVersion(workbookId, 1);

      assert.ok(version);
      assert.equal(version.version_num, 1);
      assert.equal(version.message, 'Test version');
      assert.ok(version.data_json);
      assert.equal(typeof version.data_json, 'object');
    });

    test('returns null for non-existent version', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const version = versionManager.getVersion(workbookId, 999);
      assert.equal(version, null);
    });

    test('returns null for non-existent workbook', () => {
      cleanTables();
      const version = versionManager.getVersion('non-existent', 1);
      assert.equal(version, null);
    });
  });

  describe('restoreVersion', () => {
    test('returns the workbook data for the specified version', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'v1');
      versionManager.saveVersion(workbookId, { ...data, sheets: [{ ...data.sheets[0], cells: [{ id: 'c-new', row: 0, col: 0, value: 'Modified', formula: null }] }] }, 'v2');

      const restored = versionManager.restoreVersion(workbookId, 1);

      assert.ok(restored);
      assert.equal(restored.sheets[0].cells[0].value, 'Hello');
    });

    test('throws error for non-existent version', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);

      assert.throws(
        () => versionManager.restoreVersion(workbookId, 999),
        /Version 999 not found/
      );
    });
  });

  describe('version limit pruning', () => {
    test('prunes oldest versions when limit exceeded', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();
      const limit = 3;
      const vm = createVersionManager(db, { versionLimit: limit });

      for (let i = 1; i <= 5; i++) {
        vm.saveVersion(workbookId, data, `v${i}`);
      }

      const versions = vm.listVersions(workbookId);
      assert.equal(versions.length, limit);
      assert.equal(versions[0].version_num, 5);
      assert.equal(versions[2].version_num, 3);
      // Versions 1 and 2 should be pruned
    });

    test('default limit is 100', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();
      const vm = createVersionManager(db); // default limit

      for (let i = 1; i <= 101; i++) {
        vm.saveVersion(workbookId, data, `v${i}`);
      }

      const versions = vm.listVersions(workbookId, { limit: 200 });
      assert.equal(versions.length, 100);
      assert.equal(versions[0].version_num, 101);
      assert.equal(versions[99].version_num, 2);
    });
  });

  describe('getVersionCount', () => {
    test('returns correct count', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      assert.equal(versionManager.getVersionCount(workbookId), 0);

      versionManager.saveVersion(workbookId, data, 'v1');
      assert.equal(versionManager.getVersionCount(workbookId), 1);

      versionManager.saveVersion(workbookId, data, 'v2');
      assert.equal(versionManager.getVersionCount(workbookId), 2);
    });
  });

  describe('deleteVersion', () => {
    test('deletes a specific version', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const data = createWorkbookData();

      versionManager.saveVersion(workbookId, data, 'v1');
      versionManager.saveVersion(workbookId, data, 'v2');
      versionManager.saveVersion(workbookId, data, 'v3');

      const deleted = versionManager.deleteVersion(workbookId, 2);
      assert.equal(deleted, true);

      const versions = versionManager.listVersions(workbookId);
      assert.equal(versions.length, 2);
      assert.equal(versions[0].version_num, 3);
      assert.equal(versions[1].version_num, 1);
    });

    test('returns false for non-existent version', () => {
      cleanTables();
      const workbookId = createTestWorkbook(db);
      const deleted = versionManager.deleteVersion(workbookId, 999);
      assert.equal(deleted, false);
    });
  });

  describe('createVersionManager factory', () => {
    test('returns a VersionManager instance', () => {
      const vm = createVersionManager(db, { versionLimit: 50 });
      assert.ok(vm instanceof VersionManager);
      assert.equal(vm.versionLimit, 50);
    });
  });
});