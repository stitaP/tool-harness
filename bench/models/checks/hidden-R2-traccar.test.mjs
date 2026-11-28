// Research task R2 (US0447): rider GPS from Traccar. The model must research Traccar's REST API and write research/traccar.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
const { fetchPositions, toRiderLocations } = await import(new URL("../research/traccar.mjs", import.meta.url));
test("R2: fetchPositions calls GET /api/positions with basic auth and returns the array", { timeout: 5000 }, async () => {
  let seen = null;
  const srv = http.createServer((req, res) => { seen = { url: req.url, auth: req.headers.authorization, method: req.method }; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify([{ deviceId: 7, latitude: 17.72, longitude: 83.3, speed: 10, fixTime: "2026-11-26T10:00:00Z" }])); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const out = await fetchPositions(`http://127.0.0.1:${srv.address().port}`, { user: "admin", password: "secret" });
    assert.equal(seen.method, "GET"); assert.match(seen.url, /^\/api\/positions/);
    assert.equal(seen.auth, "Basic " + Buffer.from("admin:secret").toString("base64"));
    assert.equal(out.length, 1); assert.equal(out[0].deviceId, 7);
  } finally { srv.close(); }
});
test("R2: toRiderLocations maps devices to riders and converts knots to km/h", { timeout: 5000 }, () => {
  const out = toRiderLocations([{ deviceId: 7, latitude: 17.72, longitude: 83.3, speed: 10, fixTime: "2026-11-26T10:00:00Z" }], { 7: "rider-ravi" });
  assert.equal(out.length, 1);
  assert.equal(out[0].riderId, "rider-ravi");
  assert.ok(Math.abs(out[0].speedKmh - 18.52) < 0.01, `10 knots should be 18.52 km/h, got ${out[0].speedKmh}`);
  assert.equal(out[0].lat, 17.72); assert.equal(out[0].lng, 83.3);
});
test("R2: research notes explain the positions endpoint and knots, citing at least two sources", () => {
  assert.ok(existsSync(new URL("../research/traccar.md", import.meta.url)), "research/traccar.md missing");
  const md = readFileSync(new URL("../research/traccar.md", import.meta.url), "utf8");
  assert.match(md, /\/api\/positions/); assert.match(md, /knot/i);
  assert.ok((md.match(/https?:\/\/[^\s)]+/g) ?? []).length >= 2, "notes should cite at least two URLs");
});
