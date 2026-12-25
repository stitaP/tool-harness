import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, query, nativePasswordToken } from '../../src/db/mysql.mjs';
import * as mysql from '../../src/db/drivers/mysql.mjs';

test('MySQL compatibility module re-exports the wire driver API', () => {
  assert.equal(connect, mysql.connect);
  assert.equal(query, mysql.query);
  assert.equal(nativePasswordToken, mysql.nativePasswordToken);
});
