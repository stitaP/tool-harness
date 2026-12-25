import { test } from 'node:test';
import assert from 'node:assert/strict';

// Sample test proving the node:test harness works.
// Tests in tests/ can import pure-logic modules from src/ via relative
// paths, e.g. `import { foo } from '../src/foo.mjs';`
test('sample: harness runs a passing test', () => {
  assert.equal(1 + 1, 2);
});
