import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDriver, listDrivers, BaseDriver, DRIVER_TYPES, DatabaseDriverError } from '../../../src/db/drivers/index.mjs';

test('driver registry lists all built-in drivers and constructs instances', () => {
  const names = listDrivers().map((d) => d.name).sort();
  assert.deepEqual(names, ['csv', 'mysql', 'postgres', 'rest', 'sqlite']);
  for (const t of Object.values(DRIVER_TYPES)) {
    assert.ok(getDriver(t) instanceof BaseDriver);
  }
  assert.throws(() => getDriver('invalid'), DatabaseDriverError);
});
