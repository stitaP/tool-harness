// US01526 — run by `npm test -- maps`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getMapProvider, mapsModule, trackingMarkers } from "../src/modules/maps.ts";
import { Fleet } from "../src/modules/evFleet.ts";

test("maps: the approved free provider is OpenStreetMap and never Google Maps", () => {
  const p = getMapProvider();
  assert.equal(p.provider, "openstreetmap");
  assert.ok(!p.provider.includes("google"));
  assert.ok(!p.tileUrlTemplate.includes("google"));
  assert.ok(p.tileUrlTemplate.includes("tile.openstreetmap.org"));
  assert.ok(p.attribution.length > 0);
  assert.ok(p.maxZoom >= 19);
});

test("maps: tracking markers are rendered for the fleet and the depot", () => {
  const f = new Fleet();
  f.add({ id: "EV-01", registration: "AP 39 EV 0001 (TODO_OWNER)", batteryKwh: 30, kwhPerKm: 0.15, payloadKg: 600, socPct: 90, position: { lat: 17.684, lng: 83.205 }, status: "idle" });
  const markers = trackingMarkers(f.all());
  assert.equal(markers.length, 2);
  assert.equal(markers[0].id, "EV-01");
  assert.deepEqual(markers[0].position, { lat: 17.684, lng: 83.205 });
  assert.equal(markers[1].id, "depot");
});

test("maps: the module can be switched off like the other modules", () => {
  mapsModule.enabled = false;
  try {
    assert.throws(() => getMapProvider(), /switched off/);
    assert.throws(() => trackingMarkers([]), /switched off/);
  } finally { mapsModule.enabled = true; }
});
