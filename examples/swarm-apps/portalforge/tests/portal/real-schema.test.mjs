// The Portal catalog code (src/portal/api-storage.mjs) must work on the app's real database (src/db/schema.sql via
// openDatabase), not only on the private tables initApiTables() makes for unit tests. Found 2026-12-09 while recording
// how-to video 3: GET /api/portal/catalogs crashed the server with "no such column: style", then "no such column: spec_hash".
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAndSeedDemoDb } from "../../media/tutorials/seed.mjs";
import { listCatalogs, getCatalog, listVersions, getVersion } from "../../src/portal/api-storage.mjs";

test("portal catalog functions read the real schema (seeded demo database)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pf-real-schema-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = createAndSeedDemoDb(join(dir, "demo.sqlite"));

  const catalogs = listCatalogs(db);
  const orders = catalogs.find((c) => c.id === "demo-api-orders");
  assert.ok(orders, `demo-api-orders listed: ${JSON.stringify(catalogs)}`);
  assert.equal(orders.name, "Orders API");
  assert.equal(orders.style, "rest", "style comes from api_catalog.kind");

  assert.equal(getCatalog("demo-api-orders", db)?.name, "Orders API");

  const versions = listVersions("demo-api-orders", db);
  assert.ok(versions.length >= 1, "the seeded version is listed");
  const v = getVersion("demo-api-orders", versions.at(-1).version, db);
  assert.ok(v, "getVersion returns the seeded version");
  assert.ok(Array.isArray(v.operations ?? v.model?.operations ?? v.endpoints), `operations come from api_versions.model_json: ${JSON.stringify(v).slice(0, 300)}`);
});
