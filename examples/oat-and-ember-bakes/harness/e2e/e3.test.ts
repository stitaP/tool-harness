// US0166 — end-to-end check of vendor bidding, payment and tracking (epic E3): `npm test -- e2eE3`.
// Runs the whole flow offline through the modules on main: test reports qualify vendors → live reverse auction → award
// and purchase order → scheduled pickup on the EV fleet (tracked, then collected) or the vendor's own transport → a test
// payment through the company's own UPI collection, confirmed from the bank statement. No live services or credentials:
// Traccar positions are fed in as tracking updates, the UPI ID is a sample (the real one is TODO_OWNER), and vendor
// payouts are made by the owner from the bank app, so they are not automated here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TestReportStore, type UploadInput } from "../../src/modules/testReports.ts";
import { ReverseAuction, auctionModule } from "../../src/modules/auction.ts";
import { Fleet, fleetModule, type EvVehicle } from "../../src/modules/evFleet.ts";
import { planRoute, type Stop } from "../../src/modules/routes.ts";
import { PickupBook } from "../../src/modules/fleetPickup.ts";
import { advanceVendorTransport, startVendorTransport } from "../../src/modules/vendorTransport.ts";
import { UpiDirectProvider, type UpiConfig } from "../../src/modules/upi.ts";
import { parseStatement, reconcile } from "../../src/modules/statement.ts";

const today = new Date("2026-11-22T06:00:00Z");
const T0 = Date.parse("2026-11-23T04:30:00Z");          // auction opens 10:00 IST
const MIN = 60_000;
const VENDORS = { anakapalle: { lat: 17.691, lng: 83.004 }, pendurthi: { lat: 17.81, lng: 83.2 }, vizianagaram: { lat: 18.106, lng: 83.395 } };
const sha = (n: number) => n.toString(16).padStart(64, "0");
const report = (vendorId: string, n: number, extra: Partial<UploadInput> = {}): UploadInput => ({
  vendorId, rawMaterial: "ragi flour", batchNo: `B-${n}`, labName: "NABL lab (sample)", reportDate: "2026-11-10",
  fileName: `${vendorId}-ragi.pdf`, sizeBytes: 250_000, sha256: sha(n), results: { moisture: "11.2%", aflatoxin: "below limit" }, ...extra });
const van: EvVehicle = { id: "EV-01", registration: "TODO_OWNER", batteryKwh: 30, kwhPerKm: 0.15, payloadKg: 600, socPct: 90, position: { lat: 17.684, lng: 83.205 }, status: "idle" };
const upiCfg: UpiConfig = { payee_vpa: "oatandember@examplebank", payee_name: "Oat & Ember Bakes", merchant_category_code: "5462", ref_prefix: "CC", link_valid_hours: 24, amount_match_window_hours: 48 };

/** Vendors with an accepted, unexpired test report for the material may bid. */
function qualified(store: TestReportStore, vendors: string[], material: string): string[] {
  const expired = new Set(store.expired(today).map((r) => r.id));
  return vendors.filter((v) => store.forVendor(v).some((r) => r.rawMaterial === material && r.status === "accepted" && !expired.has(r.id)));
}

function runFlow() {
  // 1. test reports decide who may bid
  const reports = new TestReportStore();
  const a = reports.upload(report("anakapalle", 1), today);
  const p = reports.upload(report("pendurthi", 2), today);
  const z = reports.upload(report("vizianagaram", 3, { results: { moisture: "15.8%" } }), today);
  reports.review(a.id, "accepted", "QA");
  reports.review(p.id, "accepted", "QA");
  reports.review(z.id, "rejected", "QA", "moisture above 12%");
  const bidders = qualified(reports, Object.keys(VENDORS), "ragi flour");

  // 2. live reverse auction (₹ per kg); a last-minute bid extends the close
  const auction = new ReverseAuction("ragi flour, 300 kg", T0, 30 * MIN, bidders);
  auction.bid("anakapalle", 62, T0 + 2 * MIN);
  auction.bid("pendurthi", 60.5, T0 + 10 * MIN);
  const refused = (() => { try { auction.bid("vizianagaram", 55, T0 + 12 * MIN); return ""; } catch (e) { return (e as Error).message; } })();
  auction.bid("anakapalle", 59, T0 + 29 * MIN);                   // inside the last 2 minutes → extended
  auction.tick(T0 + 40 * MIN);
  const award = auction.result();

  // 3. purchase order and scheduled pickup on the EV fleet, planned with a delivery, tracked, collected
  const po = { id: "PO-0001", vendor: award.winner!, material: "ragi flour", kg: 300, rateInr: award.priceInr!, totalInr: 300 * award.priceInr! };
  const fleet = new Fleet(); fleet.add(van);
  const book = new PickupBook();
  const pickup = book.schedule({ vendor: po.vendor, purchaseOrder: po.id, position: VENDORS[po.vendor as keyof typeof VENDORS], kg: po.kg, window: { date: "2026-11-24", start: "09:00", end: "11:00" }, mode: "company_fleet" });
  book.assign(pickup.id, "EV-01");
  const delivery: Stop = { id: "deliver-Sample Nagar", kind: "delivery", position: { lat: 17.689, lng: 83.214 }, kg: 40 };
  const route = planRoute(fleet.get("EV-01"), [...book.stopsFor("2026-11-24", "EV-01"), delivery]);
  const tracked = fleet.track("EV-01", { lat: 17.692, lng: 83.006 }, "2026-11-24T04:05:00Z", 0, 74);   // Traccar update at the vendor
  const collected = book.collect(pickup.id);

  // 4. a second lot comes by the runner-up's own transport, tracked to delivery
  const lot2 = book.schedule({ vendor: "pendurthi", purchaseOrder: "PO-0002", position: VENDORS.pendurthi, kg: 120, window: { date: "2026-11-24", start: "14:00", end: "16:00" }, mode: "vendor_transport" });
  let transport = startVendorTransport(lot2, "2026-11-24T08:00:00Z", "vendor's tempo (TODO_OWNER: number)");
  for (const [s, at] of [["dispatched", "08:30"], ["in_transit", "09:00"], ["delivered", "10:15"]] as const) transport = advanceVendorTransport(transport, s, `2026-11-24T${at}:00Z`);

  // 5. a test payment through the company's own UPI collection, confirmed from the bank statement
  const upi = new UpiDirectProvider(upiCfg, () => new Date("2026-11-24T05:00:00Z"));
  const pay = upi.createIntent("SO-1001", 44000);
  const statement = `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
24/11/26,UPI-ASHA K-asha@okaxis-412345678901-${pay.ref} cookies,0000412345678901,24/11/26,,440.00,10440.00
24/11/26,NEFT CR-SOMEONE-INVOICE 77,N3261234567,24/11/26,,5000.00,15440.00`;
  const matched = reconcile(upi, parseStatement(statement));
  return { bidders, auction, refused, award, po, route, tracked, collected, transport, pay, matched, upi };
}

test("e2eE3: only vendors with an accepted test report may bid", () => {
  const r = runFlow();
  assert.deepEqual(r.bidders, ["anakapalle", "pendurthi"]);
  assert.match(r.refused, /vizianagaram is not qualified/);
});

test("e2eE3: the live reverse auction awards the lowest bid and extends on a last-minute bid", () => {
  const r = runFlow();
  assert.deepEqual(r.award, { winner: "anakapalle", priceInr: 59, reason: "lowest bid" });
  assert.ok(r.auction.events.some((e) => e.type === "extended"));
  assert.deepEqual(r.po, { id: "PO-0001", vendor: "anakapalle", material: "ragi flour", kg: 300, rateInr: 59, totalInr: 17700 });
});

test("e2eE3: the winner's lot is picked up by the EV fleet, routed with a delivery, tracked and collected", () => {
  const r = runFlow();
  assert.deepEqual([...r.route.order].sort(), ["deliver-Sample Nagar", "pickup-PU-0001"]);
  assert.equal(r.route.legs.at(-1)?.to, "depot");
  assert.equal(r.tracked.status, "idle"); assert.equal(r.tracked.socPct, 74);
  assert.equal(r.tracked.position.at, "2026-11-24T04:05:00Z");
  assert.equal(r.collected.status, "collected");
});

test("e2eE3: a lot by the vendor's own transport is tracked to delivery", () => {
  const r = runFlow();
  assert.equal(r.transport.status, "delivered");
  assert.deepEqual(r.transport.history.map((h) => h.status), ["scheduled", "dispatched", "in_transit", "delivered"]);
});

test("e2eE3: a test payment by UPI is confirmed from the bank statement, with no gateway", () => {
  const r = runFlow();
  assert.match(r.pay.link, /^upi:\/\/pay\?pa=oatandember%40examplebank&/);
  assert.deepEqual(r.matched.paid.map((x) => x.payment.order_id), ["SO-1001"]);
  assert.equal(r.upi.get(r.pay.id).paid_utr, "412345678901");
  assert.equal(r.matched.unmatched.length, 1, "the unrelated NEFT credit is listed, not matched");
});

test("e2eE3: with the auction or EV fleet switched off the flow refuses cleanly", () => {
  auctionModule.enabled = false;
  try { assert.throws(() => new ReverseAuction("x", T0, MIN, ["a"]), /auction module is switched off/); } finally { auctionModule.enabled = true; }
  fleetModule.enabled = false;
  try {
    assert.throws(() => new PickupBook().schedule({ vendor: "a", purchaseOrder: "PO-9", position: VENDORS.anakapalle, kg: 10, window: { date: "2026-11-24", start: "09:00", end: "10:00" }, mode: "company_fleet" }), /EV fleet module is switched off/);
  } finally { fleetModule.enabled = true; }
});
