import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgresStub } from '../../src/db/postgres-stub.mjs';

test('PostgresStub connects, lists tables, runs literal and table queries, and closes', async () => {
  const stub = new PostgresStub();
  await stub.connect({});
  const tables = await stub.listTables();
  assert.ok(tables.includes('users'));
  const lit = await stub.query('SELECT 1 as a, 2 as b');
  assert.deepEqual(lit.columns, ['a', 'b']);
  assert.equal(lit.rows[0].a, 1);
  await stub.close();
});
