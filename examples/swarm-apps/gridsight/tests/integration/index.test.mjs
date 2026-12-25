import test from 'node:test';
import assert from 'node:assert/strict';
import * as integration from '../../src/integration/index.mjs';

test('integration entry point loads without side effects', () => {
  assert.deepEqual(Object.keys(integration), []);
});
