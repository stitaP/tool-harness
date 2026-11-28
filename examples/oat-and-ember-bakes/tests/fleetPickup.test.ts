// US01523 — run by the card's check: `npm test -- fleet` (every test name starts with "fleet pickup").
import { test } from "node:test";
import assert from "node:assert/strict";
import { fleetModule, type EvVehicle } from "../src/modules/evFleet.ts";
import { planRoute } from "../src/modules/routes.ts";
import { OWNER_INPUTS, PickupBook, validatePickup, type PickupRequest } from "../src/modules/fleetPickup.ts";
import { advanceVendorTransport, nextStatuses, startVendorTransport } from "../src/modules/vendorTransport.ts";

const ragi: PickupRequest = { vendor: "Anakapalle Millets (sample)", purchaseOrder: "PO-0001", position: { lat: 17.691, lng: 83.004 }, kg: 300, window: { date: "2026-11-24", start: "09:00", end: "11:00" }, mode: "company_fleet" };
const jaggery: PickupRequest = { ...ragi, vendor: "Vizag Jaggery (sample)", purchaseOrder: "PO-0002", position: { lat: 17.73, lng: 83.3 }, kg: 80, window: { date: "2026-11-24", start: "07:30", end: "08:30" } };
const van: EvVehicle = { id: "EV-01", registration: "TODO_OWNER", batteryKwh: 30, kwhPerKm: 0.15, payloadKg: 600, socPct: 90, position: { lat: 17.684, lng: 83.205 }, status: "idle" };

test("fleet pickup: a scheduled pickup is created with an id, its window and status", () => {
  const book = new PickupBook();
  const p = book.schedule(ragi);
  assert.equal(p.id, "PU-0001"); assert.equal(p.status, "scheduled");
  assert.deepEqual(p.window, ragi.window);
  assert.equal(book.schedule(jaggery).id, "PU-0002");
  assert.deepEqual(book.onDate("2026-11-24").map((x) => x.id), ["PU-0001", "PU-0002"]);
});

test("fleet pickup: bad requests are refused with the reason", () => {
  assert.deepEqual(validatePickup(ragi), []);
  assert.deepEqual(validatePickup({ ...ragi, kg: 0 }), ["weight must be more than 0 kg"]);
  assert.deepEqual(validatePickup({ ...ragi, window: { date: "2026-11-24", start: "11:00", end: "09:00" } }), ["window must end after it starts"]);
  assert.deepEqual(validatePickup({ ...ragi, window: { date: "24/11/2026", start: "9", end: "11:00" } }), ["window date must be YYYY-MM-DD", "window times must be HH:MM"]);
  assert.throws(() => new PickupBook().schedule({ ...ragi, purchaseOrder: " " }), /purchase order is required/);
});

test("fleet pickup: company-fleet pickups become route stops, earliest window first, planned with the EV", () => {
  const book = new PickupBook();
  const a = book.schedule(ragi); const b = book.schedule(jaggery);
  book.schedule({ ...ragi, purchaseOrder: "PO-0003", mode: "vendor_transport" });          // not a fleet stop
  book.assign(a.id, "EV-01"); book.assign(b.id, "EV-01");
  const stops = book.stopsFor("2026-11-24", "EV-01");
  assert.deepEqual(stops.map((s) => s.id), ["pickup-PU-0002", "pickup-PU-0001"]);
  assert.ok(stops.every((s) => s.kind === "pickup"));
  const plan = planRoute(van, stops);
  assert.deepEqual([...plan.order].sort(), ["pickup-PU-0001", "pickup-PU-0002"]);
  assert.equal(plan.legs.at(-1)?.to, "depot");
  book.collect(a.id);
  assert.deepEqual(book.stopsFor("2026-11-24").map((s) => s.id), ["pickup-PU-0002"]);
});

test("fleet pickup: vendor transport status is tracked through its states", () => {
  const book = new PickupBook();
  const p = book.schedule({ ...ragi, mode: "vendor_transport" });
  assert.throws(() => book.assign(p.id, "EV-01"), /vendor's own transport/);
  let t = startVendorTransport(p, "2026-11-24T08:00:00+05:30", "vendor's tempo");
  assert.deepEqual(nextStatuses(t), ["dispatched", "cancelled"]);
  t = advanceVendorTransport(t, "dispatched", "2026-11-24T08:10:00+05:30");
  t = advanceVendorTransport(t, "in_transit", "2026-11-24T08:20:00+05:30");
  assert.throws(() => advanceVendorTransport(t, "cancelled", "2026-11-24T08:30:00+05:30"), /cannot go from in_transit to cancelled/);
  t = advanceVendorTransport(t, "delivered", "2026-11-24T09:40:00+05:30");
  assert.deepEqual(t.history.map((h) => h.status), ["scheduled", "dispatched", "in_transit", "delivered"]);
  assert.deepEqual(nextStatuses(t), []);
  assert.throws(() => startVendorTransport(book.schedule(ragi), "2026-11-24T08:00:00+05:30"), /company fleet/);
});

test("fleet pickup: with the EV fleet switched off only vendor transport can be booked; owner inputs stay open", () => {
  fleetModule.enabled = false;
  try {
    assert.throws(() => new PickupBook().schedule(ragi), /EV fleet module is switched off/);
    assert.equal(new PickupBook().schedule({ ...ragi, mode: "vendor_transport" }).status, "scheduled");
  } finally { fleetModule.enabled = true; }
  assert.ok(OWNER_INPUTS.every((x) => x.startsWith("TODO_OWNER")));
});
