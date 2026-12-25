import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresWireDriver, PostgresDriver, ScramSha256Client, createPostgresWireDriver } from '../../src/db/postgres.mjs';
import * as postgres from '../../src/db/drivers/postgres-driver.mjs';

test('PostgreSQL compatibility module re-exports the wire driver API', () => {
  assert.equal(PostgresWireDriver, postgres.PostgresWireDriver);
  assert.equal(PostgresDriver, postgres.PostgresDriver);
  assert.equal(ScramSha256Client, postgres.ScramSha256Client);
  assert.equal(createPostgresWireDriver, postgres.createPostgresWireDriver);
});
