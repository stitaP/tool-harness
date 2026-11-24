// US01524 — run by `npm test -- evFleet`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Fleet, fleetModule, rangeKm, type EvVehicle } from "../src/modules/evFleet.ts";
import { planRoute, roadKm, type Stop } from "../src/modules/routes.ts";

const van = (soc = 90): EvVehicle => ({ id: "EV-01", registration: "AP 39 EV 0001 (TODO_OWNER)", batteryKwh: 30, kwhPerKm: 0.15, payloadKg: 600, socPct: soc, position: { lat: 17.684, lng: 83.205 }, status: "idle" });
const stops: Stop[] = [
  { id: "deliver-MVP-Colony", kind: "delivery", position: { lat: 17.742, lng: 83.336 }, kg: 60 },
  { id: "pickup-ragi-Anakapalle", kind: "pickup", position: { lat: 17.691, lng: 83.004 }, kg: 300 },
  { id: "deliver-Sample Nagar", kind: "delivery", position: { lat: 17.689, lng: 83.214 }, kg: 40 },
];

test("evFleet: create an EV and plan a route that visits every stop and returns to the depot", () => {
  const f = new Fleet(); const v = f.add(van());
  const p = planRoute(v, stops);
  assert.deepEqual(p.order[0], "deliver-Sample Nagar", "nearest first");
  assert.deepEqual([...p.order].sort(), stops.map((s) => s.id).sort());
  assert.equal(p.legs.at(-1)?.to, "depot"); assert.deepEqual(p.chargeStops, []);
  assert.ok(p.totalKm > 40 && p.totalKm < 120, `total ${p.totalKm} km`);
  assert.equal(p.energyKwh, Math.round(p.totalKm * 0.15 * 10) / 10);
});

test("evFleet: a low battery sends the van to the nearest charger first; with no charger in reach it refuses", () => {
  const low = van(25);   // 10% usable → 20 km
  const chargers = [{ id: "C1", name: "Sample Nagar charger", position: { lat: 17.70, lng: 83.22 }, kw: 30 }, { id: "C2", name: "Far charger", position: { lat: 18.3, lng: 83.9 }, kw: 60 }];
  const p = planRoute(low, stops, chargers);
  assert.deepEqual(p.chargeStops, ["Sample Nagar charger"]);
  assert.throws(() => planRoute(van(16), stops, []), /no charger within range/);
  assert.ok(Math.abs(rangeKm(van(90)) - 150) < 0.01);
  assert.ok(roadKm({ lat: 17.684, lng: 83.205 }, { lat: 17.742, lng: 83.336 }) > 15);
});

test("evFleet: payload limits and tracking updates", () => {
  assert.throws(() => planRoute(van(), [{ id: "big", kind: "delivery", position: { lat: 17.7, lng: 83.3 }, kg: 700 }]), /more than the 600 kg payload/);
  const f = new Fleet(); f.add(van());
  const t = f.track("EV-01", { lat: 17.70, lng: 83.25 }, "2026-11-22T09:00:00Z", 32, 70);
  assert.equal(t.status, "on_route"); assert.equal(t.socPct, 70); assert.equal(t.position.at, "2026-11-22T09:00:00Z");
  assert.throws(() => f.add(van()), /already exists/);
});

test("evFleet: the EV fleet module can be removed (switched off)", () => {
  fleetModule.enabled = false;
  try {
    assert.throws(() => new Fleet().add(van()), /switched off/);
    assert.throws(() => planRoute(van(), stops), /switched off/);
  } finally { fleetModule.enabled = true; }
});
