// US0186 — end-to-end check of fleet tracking and routing (epic E5): `npm test -- e2eE5`.
// Offline (no Docker): Traccar positions are fed in as Traccar's own Position JSON, geofences use test locations, and
// routes come from the day planner's offline path. Pass criteria: harness/business/E5/fleet-tracking-routing.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Fleet, type EvVehicle } from "../../src/modules/evFleet.ts";
import { applyPosition } from "../../src/modules/tracking.ts";
import { createRequests, insideGeofence, pendingInputs, type GeofenceSpec } from "../../src/modules/geofences.ts";
import { planDayOffline, type DayProblem } from "../../src/modules/dayPlan.ts";

const json = (p: string) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"));
const vehicles = json("data/fleet/vehicles.json").vehicles as (EvVehicle & { licensePlate: string })[];
const fencesCfg = json("config/traccar.geofences.json").geofences as GeofenceSpec[];
const alerts = json("config/traccar.alerts.json").alerts;
const day = json("data/routes/daily_routes.json") as DayProblem;
// test-only locations (the owner's are TODO_OWNER); the vendor point is the test day's pickup job
const TEST_LOC: Record<string, [number, number]> = { Factory: [17.684, 83.205], "Vendor Pickup": [17.691, 83.004], Delivery: [17.7231, 83.3013] };
const fences = fencesCfg.map((f) => ({ ...f, center: { lat: TEST_LOC[f.name][0], lng: TEST_LOC[f.name][1] } }));
const devices: Record<number, string> = { 11: "EV-01", 12: "EV-02" };   // Traccar device ids → vans (test mapping)

function fleetWithVans(): Fleet {
  const f = new Fleet();
  for (const v of vehicles) f.add({ id: v.id, registration: v.licensePlate, batteryKwh: v.batteryKwh, kwhPerKm: v.kwhPerKm, payloadKg: v.payloadKg, socPct: v.socPct, position: v.position, status: "idle" });
  return f;
}

test("e2eE5: a tracked van reports its position from Traccar and the fleet shows it", () => {
  const fleet = fleetWithVans();
  const v = applyPosition(fleet, { deviceId: 11, latitude: 17.7, longitude: 83.25, speed: 20, fixTime: "2026-11-24T04:00:00Z" }, devices);
  assert.deepEqual([v.position.lat, v.position.lng, v.position.at], [17.7, 83.25, "2026-11-24T04:00:00Z"]);
  assert.equal(v.speedKmh, 37); assert.equal(v.status, "on_route");          // 20 knots = 37.04 km/h
  assert.throws(() => applyPosition(fleet, { deviceId: 99, latitude: 17.7, longitude: 83.2, fixTime: "2026-11-24T04:00:00Z" }, devices), /not mapped to a company van/);
});

test("e2eE5: geofences are set up for factory, vendor pickup and delivery, and the van is detected at the vendor", () => {
  assert.deepEqual(pendingInputs(fencesCfg), ["Factory", "Vendor Pickup", "Delivery"], "the real locations are still owner inputs");
  const reqs = createRequests(fences, alerts);
  assert.equal(reqs.filter((r) => r.path === "/api/geofences").length, 3);
  assert.deepEqual(reqs.filter((r) => r.path === "/api/notifications").map((r) => r.body?.type), ["geofenceEnter", "geofenceExit"]);
  const fleet = fleetWithVans();
  const v = applyPosition(fleet, { deviceId: 11, latitude: 17.6912, longitude: 83.0042, speed: 0, fixTime: "2026-11-24T04:30:00Z" }, devices);
  const at = fences.filter((f) => insideGeofence(f, v.position.lat, v.position.lng)).map((f) => f.name);
  assert.deepEqual(at, ["Vendor Pickup"]);
  assert.equal(v.status, "idle", "stopped at the vendor");
});

test("e2eE5: the day's route combines the pickup and the delivery within battery range and load", () => {
  const plan = planDayOffline(day);
  assert.equal(plan.summary.unassigned, 0);
  assert.deepEqual(plan.routes[0].steps.filter((s) => s.type === "job").map((s) => s.id).sort(), [1, 2]);
  assert.ok(plan.routes[0].distance <= day.vehicles[0].max_distance);
  assert.equal(plan.dispatched, false);
  // the route's stops are inside the matching geofences: tracking and routing agree on the places
  const pickup = day.jobs.find((j) => j.pickup)!;
  assert.ok(insideGeofence(fences.find((f) => f.kind === "vendor_pickup")!, pickup.location[1], pickup.location[0]));
});

test("e2eE5: a routing constraint failure is reported and the epic is not complete", () => {
  const short: DayProblem = { ...day, vehicles: day.vehicles.map((v) => ({ ...v, max_distance: 50_000 })) };
  const plan = planDayOffline(short);
  assert.equal(plan.summary.unassigned, 1);
  assert.match(plan.unassigned[0].reason, /cannot reach/);
  const epicComplete = plan.summary.unassigned === 0;
  assert.equal(epicComplete, false);
});
