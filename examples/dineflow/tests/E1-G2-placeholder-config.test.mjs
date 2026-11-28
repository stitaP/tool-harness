// US0407: Placeholder configuration import tests.
// Check: node --test tests/E1-G2-placeholder-config.test.mjs
//
// Acceptance criteria (card US0407):
//   - Owner can enter placeholder outlet details.
//   - Placeholder GSTIN and FSSAI values are accepted without real personal data.
//   - Required table and staff counts validate.
// Test cases:
//   - Placeholder configuration saves successfully.
//   - Missing required outlet fields blocked.
// Undo: clear imported placeholder configuration and restore default demo config.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEMO_TABLE_COUNT,
  LEGAL_PLACEHOLDER_DISPLAY,
  PLACEHOLDER_CONFIG_FILE,
  defaultPlaceholderConfig,
  exportPlaceholderConfig,
  isPendingLegalStatus,
  loadPlaceholderConfig,
  resetPlaceholderConfig,
  savePlaceholderConfig,
  validatePlaceholderConfig,
} from '../src/services/placeholderConfig.ts';
import {
  clearImportedConfig,
  currentConfig,
  exportPlaceholderValues,
  importPlaceholderConfig,
  ownerScreenModel,
} from '../src/apps/owner/config-import.ts';
import { STAFF_ROLES, TODO_OWNER, isPlaceholder, isRole } from '../src/modules/roles.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '..');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'us0407-'));
}

function validForm() {
  return {
    outletName: 'TODO_OWNER: placeholder outlet name (demo)',
    outletCity: 'Visakhapatnam',
    outletAddress: 'TODO_OWNER: placeholder address (demo)',
    gstin: 'TODO_OWNER: placeholder GSTIN (demo)',
    fssai: 'TODO_OWNER: placeholder FSSAI (demo)',
    tables: [
      { id: 'T01', seats: 4, area: 'indoor' },
      { id: 'T02', seats: 4, area: 'indoor' },
      { id: 'T03', seats: 6, area: 'rooftop' },
    ],
    staff: [
      { name: 'TODO_OWNER: placeholder staff (demo)', role: 'cashier' },
      { name: 'TODO_OWNER: placeholder staff (demo)', role: 'waiter' },
    ],
    takeawayCounter: true,
    deliveryRadiusKm: 6,
  };
}

// --- Test case 1: placeholder configuration saves successfully ------------

test('US0407: given valid placeholder outlet, table and staff values, the configuration saves to the JSON data file', () => {
  const dir = tmpDir();
  const result = importPlaceholderConfig(validForm(), dir);
  assert.equal(result.ok, true, `import must succeed: ${result.message}`);
  assert.deepEqual(result.errors, []);

  const file = path.join(dir, PLACEHOLDER_CONFIG_FILE);
  assert.ok(fs.existsSync(file), 'placeholder config JSON file must be written');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.kind, 'placeholder-config');
  assert.equal(raw.schemaVersion, 1);
  assert.equal(raw.outlet.name, validForm().outletName);
  assert.equal(raw.tables.length, 3);
  assert.equal(raw.staff.length, 2);
  assert.equal(raw.takeawayCounter, true);
  assert.equal(raw.deliveryRadiusKm, 6);

  const loaded = loadPlaceholderConfig(dir);
  assert.equal(loaded.outlet.name, validForm().outletName);
  assert.equal(loaded.tables[0].id, 'T01');
  assert.equal(loaded.staff[1].role, 'waiter');
});

test('US0407: given placeholder GSTIN and FSSAI values, they are accepted without real personal data and stay placeholders', () => {
  const dir = tmpDir();
  const form = validForm();
  const result = importPlaceholderConfig(form, dir);
  assert.equal(result.ok, true);

  const config = loadPlaceholderConfig(dir);
  // accepted as placeholders (spec line 177: no invented legal numbers)
  assert.equal(isPlaceholder(config.outlet.gstin), true);
  assert.equal(isPlaceholder(config.outlet.fssai), true);
  assert.ok(config.outlet.gstin.startsWith(`${TODO_OWNER}:`));
  assert.ok(config.outlet.fssai.startsWith(`${TODO_OWNER}:`));
  assert.equal(config.outlet.gstinStatus, 'placeholder');
  assert.equal(config.outlet.fssaiStatus, 'placeholder');
  assert.equal(isPendingLegalStatus(config.outlet.gstinStatus), true);
  assert.equal(isPendingLegalStatus(config.outlet.fssaiStatus), true);

  // a non-placeholder (real-looking) value is still accepted by the import but
  // marked pending, never confirmed, until the owner confirms it
  const dir2 = tmpDir();
  const form2 = { ...validForm(), gstin: '29ABCDE1234F1Z5', fssai: '10012345678901' };
  const result2 = importPlaceholderConfig(form2, dir2);
  assert.equal(result2.ok, true, 'a GSTIN/FSSAI value must be accepted (real ones come from the owner)');
  const config2 = loadPlaceholderConfig(dir2);
  assert.equal(config2.outlet.gstin, '29ABCDE1234F1Z5');
  assert.equal(config2.outlet.gstinStatus, 'pending');
  assert.equal(isPendingLegalStatus(config2.outlet.gstinStatus), true);
});

test('US0407: given the default demo config, it matches the spec outlet shape (24 tables, takeaway counter, 6 km delivery)', () => {
  const config = defaultPlaceholderConfig();
  assert.equal(config.tables.length, DEMO_TABLE_COUNT);
  assert.equal(DEMO_TABLE_COUNT, 24);
  assert.equal(config.takeawayCounter, true);
  assert.equal(config.deliveryRadiusKm, 6);
  assert.ok(config.tables.some((t) => t.area === 'rooftop'));
  assert.ok(config.tables.some((t) => t.area === 'indoor'));
  assert.equal(config.outlet.city, 'Visakhapatnam');
  assert.equal(isPlaceholder(config.outlet.name), true);
  assert.equal(isPlaceholder(config.outlet.gstin), true);
  assert.equal(isPlaceholder(config.outlet.fssai), true);
});

// --- Test case 2: missing required outlet fields blocked -------------------

test('US0407: given a missing outlet name, the import is blocked and nothing is saved', () => {
  const dir = tmpDir();
  const form = { ...validForm(), outletName: '' };
  const result = importPlaceholderConfig(form, dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes('outlet.name')), `errors must name outlet.name: ${result.errors}`);
  assert.ok(!fs.existsSync(path.join(dir, PLACEHOLDER_CONFIG_FILE)), 'nothing must be written when blocked');
});

test('US0407: given too few tables and staff, validation reports the required counts', () => {
  const dir = tmpDir();
  const form = { ...validForm(), tables: [], staff: [] };
  const result = importPlaceholderConfig(form, dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => /tables: at least 1/.test(e)), `table count error expected: ${result.errors}`);
  assert.ok(result.errors.some((e) => /staff: at least 1/.test(e)), `staff count error expected: ${result.errors}`);
  assert.ok(!fs.existsSync(path.join(dir, PLACEHOLDER_CONFIG_FILE)));

  const check = validatePlaceholderConfig({
    outlet: { name: 'x' },
    tables: [],
    staff: [],
  });
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => /tables: at least 1/.test(e)));
  assert.ok(check.errors.some((e) => /staff: at least 1/.test(e)));

  const badRole = validatePlaceholderConfig({
    outlet: { name: 'x' },
    tables: [{ id: 'T01', seats: 2, area: 'indoor' }],
    staff: [{ name: 'a', role: 'not-a-role' }],
  });
  assert.equal(badRole.ok, false);
  assert.ok(badRole.errors.some((e) => /staff\[0\]\.role/.test(e)), 'unknown staff role must be rejected');
});

test('US0407: given valid input, validation passes and every staff role is a known staff role', () => {
  const check = validatePlaceholderConfig({
    outlet: { name: 'TODO_OWNER: demo outlet', gstin: 'TODO_OWNER: GSTIN', fssai: 'TODO_OWNER: FSSAI' },
    tables: [{ id: 'T01', seats: 2, area: 'indoor' }],
    staff: [{ name: 'TODO_OWNER: staff', role: 'cashier' }],
  });
  assert.equal(check.ok, true, `validation must pass: ${check.errors.join('; ')}`);
  for (const s of validForm().staff) {
    assert.equal(isRole(s.role), true);
    assert.ok(STAFF_ROLES.includes(s.role));
  }
});

// --- Step 4: export placeholder-only values --------------------------------

test('US0407: given a saved placeholder config, the export contains placeholder-only values and pending legal displays', () => {
  const dir = tmpDir();
  assert.equal(importPlaceholderConfig(validForm(), dir).ok, true);

  const exp = exportPlaceholderValues(dir);
  assert.equal(exp.kind, 'placeholder-export');
  assert.equal(exp.tableCount, 3);
  assert.equal(exp.staffCount, 2);
  assert.equal(exp.outlet.gstinDisplay, LEGAL_PLACEHOLDER_DISPLAY);
  assert.equal(exp.outlet.fssaiDisplay, LEGAL_PLACEHOLDER_DISPLAY);
  assert.equal(isPlaceholder(exp.outlet.gstin), true);
  assert.equal(isPlaceholder(exp.outlet.fssai), true);
  assert.equal(isPlaceholder(exp.outlet.name), true);

  const raw = exportPlaceholderConfig(dir);
  assert.deepEqual(Object.keys(raw).sort(), [
    'deliveryRadiusKm',
    'exportedAt',
    'kind',
    'note',
    'outlet',
    'staff',
    'staffCount',
    'tableCount',
    'tables',
    'takeawayCounter',
  ]);
});

// --- Undo: clear imported config, restore default demo config --------------

test('US0407: given an imported config, clearing it restores the default demo config', () => {
  const dir = tmpDir();
  assert.equal(importPlaceholderConfig(validForm(), dir).ok, true);
  assert.equal(loadPlaceholderConfig(dir).tables.length, 3);

  const restored = clearImportedConfig(dir);
  assert.equal(restored.tables.length, DEMO_TABLE_COUNT);
  assert.equal(restored.outlet.name, defaultPlaceholderConfig().outlet.name);
  assert.equal(currentConfig(dir).staff.length, defaultPlaceholderConfig().staff.length);

  const reset = resetPlaceholderConfig(dir);
  assert.equal(reset.kind, 'placeholder-config');
  assert.equal(loadPlaceholderConfig(dir).tables.length, 24);
});

// --- Screen model -----------------------------------------------------------

test('US0407: the owner import screen model exposes the outlet, identifier, table and staff sections', () => {
  const model = ownerScreenModel();
  assert.match(model.title, /placeholder/i);
  const ids = model.sections.map((s) => s.id);
  assert.deepEqual(ids, ['outlet', 'identifiers', 'tables', 'staff', 'export']);
  assert.equal(model.defaultTableCount, 24);
  assert.ok(model.staffRoles.length > 0);
  assert.ok(model.ownerInputsNeeded.every((x) => x.startsWith(`${TODO_OWNER}:`)));
  assert.match(model.legalBadge, /placeholder/i);
});

// --- Project data file stays separated from owner inputs --------------------

test('US0407: the placeholder config file is separate from data/owner-inputs.json and does not exist by default', () => {
  const dataDir = path.join(projectRoot, 'data');
  assert.ok(fs.existsSync(path.join(dataDir, 'owner-inputs.json')));
  // demo placeholder data must not be mixed into the owner inputs file
  const ownerInputs = JSON.parse(fs.readFileSync(path.join(dataDir, 'owner-inputs.json'), 'utf8'));
  assert.equal(ownerInputs.kind, 'owner-inputs');
  assert.ok(!('tables' in ownerInputs), 'owner-inputs.json must not hold demo placeholder tables');
  // no placeholder-config.json is committed by default (created on first import)
  assert.equal(fs.existsSync(path.join(dataDir, PLACEHOLDER_CONFIG_FILE)), false);
});
