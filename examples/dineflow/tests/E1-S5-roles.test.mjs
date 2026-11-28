// US0405: Role foundation tests.
// Check: node --test tests/E1-S5-roles.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROLES,
  ROLE_KEYS,
  STAFF_ROLES,
  CUSTOMER_ROLES,
  TODO_OWNER,
  OWNER_INPUTS_FILE,
  isRole,
  appForRole,
  appPathForRole,
  canAccessApp,
  isPlaceholder,
  loadOwnerInputs,
  validateOwnerInputs,
} from '../src/modules/roles.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '..');

test('E1-S5: given the roles module loads, all required stakeholder roles are present', () => {
  const required = ['owner', 'manager', 'cashier', 'waiter', 'head_chef', 'cook', 'store_keeper', 'rider', 'customer'];
  for (const key of required) {
    assert.ok(ROLES[key], `role "${key}" must be defined`);
    assert.equal(ROLES[key].key, key);
    assert.ok(ROLES[key].label.length > 0, `role "${key}" must have a label`);
    assert.ok(ROLES[key].app.length > 0, `role "${key}" must map to an installable app`);
  }
  assert.deepEqual([...ROLE_KEYS].sort(), [...required].sort());
});

test('E1-S5: given role "cashier", appForRole returns "cashier" and access is limited to its own app', () => {
  assert.equal(appForRole('cashier'), 'cashier');
  assert.equal(appPathForRole('cashier'), 'apps/console/public/cashier/');
  assert.equal(canAccessApp('cashier', 'cashier'), true);
  assert.equal(canAccessApp('cashier', 'waiter'), false);
  assert.equal(canAccessApp('cashier', 'kitchen'), false);
  // owner/manager dashboard covers every app (spec line 35)
  assert.equal(canAccessApp('owner', 'stock'), true);
  assert.equal(canAccessApp('manager', 'rider'), true);
  // customer is public: no staff login, only the customer app
  assert.equal(canAccessApp('customer', 'customer'), true);
  assert.equal(canAccessApp('customer', 'cashier'), false);
  assert.ok(STAFF_ROLES.includes('cashier') && STAFF_ROLES.includes('rider'));
  assert.deepEqual(CUSTOMER_ROLES, ['customer']);
});

test('E1-S5: given an unknown role string, isRole returns false and appForRole throws', () => {
  assert.equal(isRole('cashier'), true);
  assert.equal(isRole('owner'), true);
  assert.equal(isRole('admin'), false);
  assert.equal(isRole(''), false);
  assert.equal(isRole(undefined), false);
  assert.throws(() => appForRole('admin'), /unknown role/);
});

test('E1-S5: given data/owner-inputs.json, every owner value is a TODO_OWNER placeholder and none is a real value', () => {
  const file = path.join(projectRoot, 'data', OWNER_INPUTS_FILE);
  assert.ok(fs.existsSync(file), 'data/owner-inputs.json must exist');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.kind, 'owner-inputs');
  assert.equal(raw.schemaVersion, 1);

  const inputs = loadOwnerInputs(path.join(projectRoot, 'data'));
  // every restaurant field is a marked placeholder, not a real value
  const missing = validateOwnerInputs(inputs);
  assert.ok(missing.length > 0, 'owner inputs must still be placeholders (nothing real supplied yet)');
  assert.ok(missing.includes('restaurant.name'));
  assert.ok(missing.includes('restaurant.ownerName'));
  assert.ok(missing.includes('restaurant.gstin'));
  assert.ok(missing.includes('restaurant.fssai'));
  assert.ok(missing.some((m) => m.startsWith('staff[0].')));
  assert.equal(isPlaceholder(inputs.restaurant.name), true);
  assert.ok(inputs.restaurant.name.startsWith(`${TODO_OWNER}:`));
  assert.equal(isPlaceholder('Some Real Restaurant'), false);
  // owner inputs are separated from demo placeholder data
  assert.ok(raw.demoPlaceholders && typeof raw.demoPlaceholders.note === 'string');
  assert.match(raw.demoPlaceholders.note, /separated|NOT stored/i);
});

test('E1-S5: given demo placeholder staff data, staff roles validate against the role constants', () => {
  // demo placeholder staff entry (from data/owner-inputs.json) must reference a
  // known staff role key once the owner fills it; the placeholder itself is
  // detected as a placeholder and isRole rejects it until replaced.
  const inputs = loadOwnerInputs(path.join(projectRoot, 'data'));
  assert.equal(inputs.staff.length >= 1, true);
  assert.equal(isPlaceholder(inputs.staff[0].role), true);
  assert.equal(isRole(inputs.staff[0].role), false);
  // every staff role key in STAFF_ROLES is a valid role
  for (const key of STAFF_ROLES) assert.equal(isRole(key), true);
});
