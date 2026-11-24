// Oat & Ember console: the owners' and staff's web app on top of the company's own modules (src/, services/, packages/,
// harness/). Local only (127.0.0.1). Sample data is labelled; facts the owners have not given yet stay "pending".
//   node apps/console/server.mjs [--port 4500]      → http://127.0.0.1:4500
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, extname, resolve } from "node:path";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const M = async (p) => import(join(ROOT, p));
const { APPROVED_SKUS } = await M("src/catalog.ts");
const { BRAND_NAME } = await M("src/brand.ts");
const search = await M("src/lib/search.ts");
const { storefrontTrending } = await M("src/lib/trending.ts");
const { shippingFeeFor, isFreeShipping, shippingRule } = await M("src/modules/checkout.ts");
const { UpiDirectProvider, isVpa } = await M("src/modules/upi.ts");
const { parseStatement, reconcile } = await M("src/modules/statement.ts");
const { READINESS, canGoLive } = await M("src/modules/payments.ts");
const { ChatbotWorkflow } = await M("harness/tools/llm-chatbot/workflow.ts");
const { ReverseAuction } = await M("src/modules/auction.ts");
const { TestReportStore, VALID_DAYS, MAX_BYTES, ALLOWED_TYPES } = await M("src/modules/testReports.ts");
const { PickupBook, OWNER_INPUTS } = await M("src/modules/fleetPickup.ts");
const { startVendorTransport, advanceVendorTransport, nextStatuses } = await M("src/modules/vendorTransport.ts");
const { Fleet, DEPOT, rangeKm } = await M("src/modules/evFleet.ts");
const { vroomInput, validateDay, planDayOffline } = await M("src/modules/dayPlan.ts");
const { pendingInputs } = await M("src/modules/geofences.ts");
const { recordFor, variance, isFulfilled, PRODUCTION_DAILY_TARGET, PRODUCTION_TARGET_PER_SKU } = await M("src/lib/dailyProduction.ts");
const { crmDashboard, leadsFromChatbot, PIPELINE } = await M("harness/dashboards/crm.ts");
const { trendingDashboard } = await M("harness/dashboards/trending.ts");

const { Accounts, ROLES, allowed, cookieOf, setCookie } = await import("./auth.mjs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]) || 4500;
const host = process.argv.includes("--host") ? process.argv[process.argv.indexOf("--host") + 1] : "127.0.0.1";
const DATA = process.env.CC_DATA || join(ROOT, "data/console"); mkdirSync(DATA, { recursive: true });
const SETTINGS = join(DATA, "settings.json");
const settings = existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, "utf8")) : {};
const ACC = new Accounts(join(DATA, "users.json"));
// Team modules built on the Team Apps board (US0201–US0204, worked by the local model). Loaded when present.
async function team(path) { try { return await import(join(ROOT, path) + `?t=${Date.now()}`); } catch { return null; } }
const MODS = { finance: "src/modules/finance.ts", tickets: "src/modules/supportTickets.ts", delivery: "src/modules/deliveryRun.ts", targets: "src/modules/salesTargets.ts" };
const CARD = { finance: "US0201", tickets: "US0202", delivery: "US0203", targets: "US0204" };
let T = {};
async function loadTeam() { for (const [k, p] of Object.entries(MODS)) T[k] = existsSync(join(ROOT, p)) ? await team(p) : null; }
const need = (k) => { if (!T[k]) throw new Error(`this part is still being built on the Team Apps board (${CARD[k]})`); return T[k]; };
// the customers' side: shop app API, Paytm QR + status, screenshot UTRs, free order updates, one timeline per order ID
const CUS = await (await import("./customer.mjs")).installCustomer({ ROOT, DATA, M, getS: () => S, shopOrder: (...a) => shopOrder(...a), allOrders: () => allOrders(), syncPaid: () => syncPaid(), note: (m) => note(m),
  shipping: () => ({ threshold: shippingRule.freeShippingAboveInr, flat: shippingFeeFor(1) }) });
const upiCfg = JSON.parse(readFileSync(join(ROOT, "config/payments/upi.json"), "utf8"));
const SAMPLE_VPA = "sample.owner@testbank";
const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

// Approximate pincode centres in Visakhapatnam for route planning (sample places; real addresses come from orders later)
const PINS = {
  "530017": ["MVP Colony", 17.7231, 83.3013], "530016": ["Dwaraka Nagar", 17.729, 83.308], "530003": ["Siripuram", 17.72, 83.317],
  "530048": ["Madhurawada", 17.81, 83.37], "530045": ["Rushikonda", 17.782, 83.385], "530000": ["Sample Nagar", 17.6868, 83.2185],
  "530028": ["Simhachalam", 17.766, 83.25], "531001": ["Anakapalli", 17.691, 83.004], "530047": ["Pendurthi", 17.81, 83.2],
};

let S;   // the whole state; reset() builds it
function reset() {
  const cfg = { ...upiCfg, payee_vpa: isVpa(settings.upi_vpa ?? "") ? settings.upi_vpa : SAMPLE_VPA };
  const upi = new UpiDirectProvider(cfg);
  const wf = new ChatbotWorkflow(() => new Date(), upi);
  S = {
    cfg, upi, wf, shopOrders: [], seq: 0, chats: {}, log: [],
    trends: JSON.parse(readFileSync(join(ROOT, "src/data/trending.json"), "utf8")).trends.map((t) => ({ ...t })),
    production: [], reports: new TestReportStore(), pickups: new PickupBook(), transports: {}, fleet: new Fleet(),
    vendors: [
      { id: "V-001", name: "Vizag Millets Co (sample)", materials: "Ragi, jowar flour", phone: "90000 00001", qualified: true },
      { id: "V-002", name: "Araku Grains (sample)", materials: "Ragi, foxtail millet", phone: "90000 00002", qualified: true },
      { id: "V-003", name: "Godavari Agro (sample)", materials: "Jaggery, cane sugar", phone: "90000 00003", qualified: true },
      { id: "V-004", name: "Anakapalli Jaggery Works (sample)", materials: "Jaggery powder", phone: "90000 00004", qualified: false },
    ],
    auctions: [], aseq: 0, plan: null, otps: {}, deliveries: T.delivery ? new T.delivery.DeliveryBook() : null, tickets: T.tickets ? new T.tickets.TicketDesk() : null,
    targets: [{ rep: "Sales rep A (sample)", month: today().slice(0, 7), targetInr: 50000 }, { rep: "Sales rep B (sample)", month: today().slice(0, 7), targetInr: 40000 }],
    repSales: [{ rep: "Sales rep A (sample)", date: today(), amountInr: 18400 }, { rep: "Sales rep B (sample)", date: today(), amountInr: 23900 }],
    crm: [
      { kind: "lead", name: "Beach Road Cafe (sample)", status: "Contacted", pipeline_stage: "Qualified", next_follow_up: today(), source: "Referral" },
      { kind: "lead", name: "Green Basket Organics (sample)", status: "Open", pipeline_stage: "New", source: "Farmers Market" },
      { kind: "retailer", name: "MVP Colony Supermart (sample)", status: "Active", pipeline_stage: "Closed Won" },
      { kind: "retailer", name: "Siripuram Bakers Corner (sample)", status: "Active", pipeline_stage: "Proposal", next_follow_up: today() },
      { kind: "distributor", name: "North Andhra Foods (sample)", status: "Prospect", pipeline_stage: "Negotiation", next_follow_up: "2026-11-28" },
    ],
  };
  CUS.fresh(S);
  S.fleet.add({ id: "EV-01", registration: "pending (owner input)", batteryKwh: 30, kwhPerKm: 0.18, payloadKg: 600, socPct: 92, position: { lat: DEPOT.lat, lng: DEPOT.lng }, status: "idle" });
  S.fleet.add({ id: "EV-02", registration: "pending (owner input)", batteryKwh: 20, kwhPerKm: 0.15, payloadKg: 400, socPct: 85, position: { lat: DEPOT.lat, lng: DEPOT.lng }, status: "idle" });
  // a little history so the screens are not empty
  shopOrder({ lines: [{ sku: "SKU-001", qty: 2 }, { sku: "SKU-004", qty: 2 }], name: "Lakshmi (sample)", phone: "9876543210", pincode: "530017", fulfilment: "delivery" });
  shopOrder({ lines: [{ sku: "SKU-003", qty: 1 }], name: "Ravi (sample)", phone: "9876501234", pincode: "530000", fulfilment: "delivery" });
  const first = S.shopOrders[0]; S.upi.markPaid(first.payment_id, "612300001111", "manual"); syncPaid();
  S.production.push(recordFor(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), 588, 560, 6));
  try { S.reports.upload({ vendorId: "V-001", rawMaterial: "Sprouted ragi flour", batchNo: "RG-1120", labName: "NABL lab (sample)", reportDate: "2026-11-15", fileName: "ragi-RG-1120.pdf", sizeBytes: 380000, sha256: "b".repeat(64), results: { moisture: "9.6%", aflatoxin: "<5 ppb" } }, new Date()); } catch {}
  const pu = S.pickups.schedule({ vendor: "Vizag Millets Co (sample)", purchaseOrder: "PO-0007", position: { lat: 17.81, lng: 83.2 }, kg: 200, window: { date: today(), start: "09:00", end: "11:00" }, mode: "company_fleet" });
  S.pickups.assign(pu.id, "EV-01");
  const vt = S.pickups.schedule({ vendor: "Godavari Agro (sample)", purchaseOrder: "PO-0008", position: { lat: 17.691, lng: 83.004 }, kg: 150, window: { date: today(), start: "10:00", end: "13:00" }, mode: "vendor_transport" });
  S.transports[vt.id] = startVendorTransport(vt, nowIso(), "Vendor's own tempo (sample)");
  if (S.tickets) { S.tickets.open({ customer: "Meena (sample)", phone: "9811122233", subject: "Where is my order WEB-00002?", channel: "phone", order_id: "WEB-00002" }, new Date(Date.now() - 5 * 3600_000)); S.tickets.open({ customer: "Kiran (sample)", subject: "Do you deliver to Vizianagaram?", channel: "email" }, new Date()); }
  syncDeliveries();
  note("Sample data loaded");
}
function note(msg) { S.log.unshift({ at: nowIso(), msg }); S.log.length = Math.min(S.log.length, 60); }

function shopOrder({ lines, name, phone, pincode, fulfilment }, by, source = "shop") {
  const items = (lines ?? []).filter((l) => l.qty > 0).map((l) => { const s = APPROVED_SKUS.find((x) => x.id === l.sku); if (!s) throw new Error(`unknown cookie ${l.sku}`); return { sku: s.id, name: s.name, qty: Math.floor(l.qty), price: s.mrpInr }; });
  if (!items.length) throw new Error("the cart is empty");
  if (!String(name ?? "").trim()) throw new Error("name is required");
  const ph = String(phone ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  if (!/^[6-9]\d{9}$/.test(ph)) throw new Error("phone must be a 10-digit Indian mobile number");
  if (fulfilment === "delivery" && !/^[1-9]\d{5}$/.test(pincode ?? "")) throw new Error("delivery needs a 6-digit pincode");
  const sub = items.reduce((a, i) => a + i.qty * i.price, 0);
  const ship = fulfilment === "delivery" ? shippingFeeFor(sub) : 0;
  const order_id = `WEB-${String(++S.seq).padStart(5, "0")}`;
  const pi = S.upi.createIntent(order_id, (sub + ship) * 100);
  const o = { order_id, source, by: by ?? null, items, subtotal: sub, shipping: ship, total: sub + ship, name: name.trim(), phone: ph, pincode: pincode ?? "", fulfilment, payment_id: pi.id, status: "pending_payment", created_at: nowIso() };
  S.shopOrders.unshift(o); note(`${source === "shop" ? "Shop" : source === "app" ? "App" : source === "web" ? "Website" : "Shop"} order ${order_id} placed: ₹${o.total}${by ? ` by ${by}` : ""}`);
  S.hub.add(order_id, "placed", `Order placed (${source === "shop" ? "console shop front" : source === "app" ? "customer app" : source === "web" ? "website" : source})${by ? ` by ${by}` : ""}: ₹${o.total}`);
  S.hub.link(order_id, "payment", pi.id);
  if (by) S.repSales.push({ rep: by, date: today(), amountInr: o.total });
  return o;
}
function syncPaid() {
  for (const o of S.shopOrders) if (o.status === "pending_payment" && S.upi.get(o.payment_id).status === "paid") { o.status = "paid"; note(`${o.order_id} paid`); }
  for (const o of S.wf.orders) if (o.status === "pending_payment" && S.upi.get(o.payment_id).status === "paid") { S.wf.markPaid(o.order_id); note(`${o.order_id} paid`); }
  if (S.hub) CUS.afterPaid();
  syncDeliveries();
}
function syncDeliveries() {
  if (!S.deliveries) return;
  const have = new Set(S.deliveries.list().map((d) => d.order_id));
  for (const o of allOrders()) if (o.status === "paid" && o.fulfilment === "delivery" && !have.has(o.order_id)) {
    const otp = String(1000 + Math.floor(Math.random() * 9000)); S.otps[o.order_id] = otp;
    try { S.deliveries.add({ order_id: o.order_id, customer: o.name, phone: o.phone, address: `${PINS[o.pincode]?.[0] ?? "Pincode"} ${o.pincode}`, packs: o.items.reduce((a, i) => a + i.qty, 0) }, otp, new Date()); S.hub?.add(o.order_id, "delivery", "Packed for delivery"); } catch {}
  }
}
function allOrders() {
  const chat = S.wf.orders.map((o) => { const s = APPROVED_SKUS.find((x) => x.id === o.intake.sku); return { order_id: o.order_id, source: "chatbot", items: [{ sku: s.id, name: s.name, qty: o.intake.quantity, price: s.mrpInr }], subtotal: o.amount_paise / 100, shipping: 0, total: o.amount_paise / 100, name: o.intake.customer_name, phone: o.intake.phone, pincode: o.intake.pincode ?? "", fulfilment: o.intake.fulfilment, payment_id: o.payment_id, status: o.status, created_at: "" }; });
  return [...S.shopOrders, ...chat].map((o) => { const p = S.upi.get(o.payment_id); return { ...o, pay: { ref: p.ref, link: p.link, status: p.status, utr: p.paid_utr, paid_source: p.paid_source, refunded: (p.refunded_paise ?? 0) / 100, expires_at: p.expires_at } }; });
}

// ---- chat assistant (demo rules; the small open-source LLM plugs in here and produces the same tool calls) ----
const SKU_WORDS = [[/ragi/i, "SKU-001"], [/choco ?chip|mini/i, "SKU-002"], [/choco ?flow|delight|molten/i, "SKU-003"], [/mango/i, "SKU-004"], [/butter ?scotch/i, "SKU-005"], [/straw ?berry/i, "SKU-006"]];
function chat(session, text) {
  const c = (S.chats[session] ??= { msgs: [], slot: {} });
  c.msgs.push({ who: "user", text });
  const out = (who, t) => c.msgs.push({ who, text: t });
  const ref = text.match(/\b(WEB|CB)-\d{5}\b/i)?.[0]?.toUpperCase();
  if (/refund|return|money back|damaged|broken/i.test(text) || c.slot.refund) {
    const R = (c.slot.refund ??= {});
    if (ref) R.order_id = ref;
    if (!R.order_id) { R.asked = "order"; out("bot", "Sorry to hear that. What is your order number? It looks like CB-00001 or WEB-00001."); return c; }
    if (!R.reason) {
      const after = (ref ? text.split(/\b(?:WEB|CB)-\d{5}\b/i)[1] ?? "" : "").replace(/^[\s,.:;-]+/, "").trim();
      const cand = after.length >= 3 ? after : R.asked === "reason" ? text.trim() : "";
      if (cand.length >= 3) R.reason = cand; else { R.asked = "reason"; out("bot", "What went wrong with the order?"); return c; }
    }
    const call = { function: { name: "capture_refund", arguments: JSON.stringify({ order_id: R.order_id, reason: R.reason }) } };
    out("tool", `capture_refund ${call.function.arguments}`);
    const order = S.shopOrders.find((o) => o.order_id === R.order_id);
    let res;
    if (order) {   // shop orders use the same refund desk and the same approval rule
      const rq = order.status === "paid" ? S.wf.refunds.capture({ order_id: order.order_id, reason: R.reason }, { order_id: order.order_id, payment_id: order.payment_id, lines: order.items.map((i) => ({ sku: i.sku, quantity: i.qty })) }, session, new Date()) : { errors: [`order ${order.order_id} is not paid`] };
      res = "errors" in rq ? { ok: false, reply: "I could not find a paid order matching that request.", errors: rq.errors } : { ok: true, ref: rq.id, reply: `Refund request ${rq.id} is recorded. A person will review it; no money moves until it is approved.` };
    } else res = S.wf.handle(call, session);
    out("bot", res.reply + (res.errors ? ` (${res.errors.join("; ")})` : ""));
    if (res.ok) note(`Refund request ${res.ref} from chat`);
    c.slot = {}; return c;
  }
  const s = c.slot;
  for (const [re, id] of SKU_WORDS) if (re.test(text)) s.sku = id;
  const pin = text.match(/\b[1-9]\d{5}\b/)?.[0]; if (pin) s.pincode = pin;
  const phone = text.replace(/[\s-]/g, "").match(/(?:\+?91)?([6-9]\d{9})/)?.[1]; if (phone) s.phone = phone;
  const qty = text.replace(/\b[1-9]\d{5}\b/g, "").replace(/[6-9]\d{4}\s?\d{5}/g, "").match(/\b(\d{1,2})\b/)?.[1]; if (qty && s.sku && !s.quantity) s.quantity = Number(qty);
  if (/pick ?up|collect/i.test(text)) s.fulfilment = "pickup"; else if (/deliver/i.test(text) || s.pincode) s.fulfilment ??= "delivery";
  const nm = text.match(/(?:my name is|i am|i'm|this is|name[:\-])\s*([A-Za-z][A-Za-z .]{1,40}?)(?=[,.]|\s+\d|\s+and\b|$)/i)?.[1]; if (nm) s.customer_name = nm.trim();
  else if (s.asked === "name" && /^[A-Za-z][A-Za-z .]{1,40}$/.test(text.split(/[,\d]/)[0].trim())) s.customer_name = text.split(/[,\d]/)[0].trim();
  if (!s.sku) { out("bot", "Hello! Which cookie would you like? Ragi Chocolate, Mini Chocochip, Delight Chocoflow, Millet Mango, Millet Butterscotch or Strawberry."); return c; }
  if (!s.quantity) { s.asked = "qty"; out("bot", `How many packs of ${APPROVED_SKUS.find((x) => x.id === s.sku).name}?`); return c; }
  if (!s.fulfilment) { out("bot", "Delivery or pickup from our kitchen? For delivery, please share your pincode."); return c; }
  if (s.fulfilment === "delivery" && !s.pincode) { out("bot", "What is the delivery pincode?"); return c; }
  if (!s.customer_name || !s.phone) { s.asked = "name"; out("bot", "May I have your name and mobile number?"); return c; }
  const args = { sku: s.sku, quantity: s.quantity, fulfilment: s.fulfilment, ...(s.pincode ? { pincode: s.pincode } : {}), customer_name: s.customer_name, phone: s.phone };
  out("tool", `capture_order ${JSON.stringify(args)}`);
  const res = S.wf.handle({ function: { name: "capture_order", arguments: JSON.stringify(args) } }, session);
  out("bot", res.reply.replace(/: upi:\/\/\S+/, ". The payment link is on your order."));
  if (res.ok) { note(`Chat order ${res.ref} captured`); c.order = res.ref; c.slot = {}; }
  return c;
}

// ---- fleet planning: VROOM + OSRM when running, else the offline planner ----
function decode(str) { let i = 0, lat = 0, lng = 0; const out = []; while (i < str.length) { for (const k of [0, 1]) { let b, sh = 0, r = 0; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lng += d; else lat += d; } out.push([lat / 1e5, lng / 1e5]); } return out; }
async function planDay(date) {
  const vans = S.fleet.all();
  const jobs = []; const meta = {}; const missing = [];
  let id = 1;
  for (const o of allOrders()) {
    if (o.status !== "paid" || o.fulfilment !== "delivery") continue;
    const p = PINS[o.pincode]; if (!p) { missing.push(`${o.order_id}: pincode ${o.pincode} has no map location yet`); continue; }
    const kg = Math.max(1, Math.round(o.items.reduce((a, i) => a + i.qty * (APPROVED_SKUS.find((x) => x.id === i.sku).packSizeG || 240), 0) / 1000));
    meta[id] = { label: `${o.order_id} · ${p[0]}`, kind: "delivery", kg }; jobs.push({ id: id++, description: meta[id - 1].label, location: [p[2], p[1]], delivery: [kg] });
  }
  for (const pu of S.pickups.onDate(date)) {
    if (pu.mode !== "company_fleet" || pu.status === "cancelled" || pu.status === "collected") continue;
    meta[id] = { label: `${pu.id} · ${pu.vendor}`, kind: "pickup", kg: pu.kg }; jobs.push({ id: id++, description: meta[id - 1].label, location: [pu.position.lng, pu.position.lat], pickup: [pu.kg] });
  }
  if (!jobs.length) throw new Error("nothing to plan: no paid delivery orders with a known pincode and no company-fleet pickups for " + date);
  const day = { vehicles: vans.map((v, i) => ({ id: i + 1, description: v.id, start: [DEPOT.lng, DEPOT.lat], end: [DEPOT.lng, DEPOT.lat], capacity: [v.payloadKg], max_distance: Math.round(rangeKm(v) * 1000) })), jobs };
  const errs = validateDay(day); if (errs.length) throw new Error(errs.join("; "));
  try {
    const r = await fetch("http://localhost:3000", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...vroomInput(day), options: { g: true } }), signal: AbortSignal.timeout(20000) });
    const sol = await r.json(); if (sol.code !== 0) throw new Error(sol.error || "VROOM error");
    S.plan = { date, engine: "VROOM + OSRM (real roads)", km: +(sol.summary.distance / 1000).toFixed(1), minutes: Math.round(sol.summary.duration / 60), unassigned: sol.unassigned.map((u) => meta[u.id].label), missing,
      routes: sol.routes.map((rt) => ({ van: day.vehicles.find((v) => v.id === rt.vehicle).description, km: +(rt.distance / 1000).toFixed(1), minutes: Math.round(rt.duration / 60), path: decode(rt.geometry),
        stops: rt.steps.filter((s) => s.type === "job").map((s) => ({ ...meta[s.job], at: [s.location[1], s.location[0]], arrive: Math.round(s.arrival / 60), load: s.load?.[0] })) })) };
  } catch (e) {
    const off = planDayOffline(day);
    S.plan = { date, engine: `offline estimate (VROOM not reachable: ${String(e.message).slice(0, 60)})`, km: off.summary?.distance ? +(off.summary.distance / 1000).toFixed(1) : null, minutes: null, unassigned: (off.unassigned ?? []).map((u) => meta[u.id]?.label), missing,
      routes: (off.routes ?? []).map((rt) => ({ van: day.vehicles.find((v) => v.id === rt.vehicle)?.description, km: rt.distance ? +(rt.distance / 1000).toFixed(1) : null, path: [[DEPOT.lat, DEPOT.lng], ...rt.steps.filter((s) => s.type === "job").map((s) => [s.location[1], s.location[0]]), [DEPOT.lat, DEPOT.lng]],
        stops: rt.steps.filter((s) => s.type === "job").map((s) => ({ ...meta[s.job], at: [s.location[1], s.location[0]] })) })) };
  }
  note(`Routes planned for ${date}: ${S.plan.km} km`);
  return S.plan;
}

function auctionView(a) {
  a.x.tick(Date.now());
  return { id: a.id, item: a.x.item, qtyKg: a.qtyKg, state: a.x.state, closesAt: a.x.closesAt, startsAt: a.startsAt, best: a.x.best() ?? null, bids: a.x.bids.slice().reverse(), refused: a.refused.slice(0, 8), qualified: [...a.x.qualified], rules: a.x.rules, result: a.x.result(), events: a.x.events.length };
}
function view(user) {
  syncPaid();
  const month = today().slice(0, 7);
  const teamView = {
    me: ACC.public(user), roles: ROLES, mods: Object.fromEntries(Object.keys(MODS).map((k) => [k, !!T[k]])), cards: CARD,
    users: user?.role === "owner" ? ACC.list() : undefined,
    deliveries: S.deliveries ? S.deliveries.list().map((d) => ({ ...d, code: ["owner", "support"].includes(user?.role) ? S.otps[d.order_id] : undefined })) : null,
    tickets: S.tickets ? { list: S.tickets.list(), overdue: S.tickets.overdue(new Date()).map((t) => t.id) } : null,
    finance: T.finance ? T.finance.dailySummary(allOrders().map((o) => ({ order_id: o.order_id, total_inr: o.total, status: o.pay.status === "paid" ? "paid" : o.pay.status.includes("refund") ? "refunded" : "pending_payment", refunded_inr: o.pay.refunded, date: (o.created_at || nowIso()).slice(0, 10) })), today()) : null,
    targets: T.targets ? { month, rows: T.targets.achievement(S.targets, S.repSales, month), board: T.targets.leaderboard(S.repSales, month) } : null,
  };
  const orders = allOrders();
  const refunds = S.wf.refunds.queue.map((r) => ({ ...r }));
  const records = [...S.crm, ...leadsFromChatbot(S.wf.events, S.crm)];
  const capturedForDemand = orders.map((o) => ({ order_id: o.order_id, intake: { sku: o.items[0].sku, quantity: o.items.reduce((a, i) => a + i.qty, 0) }, amount_paise: o.total * 100, status: o.status === "paid" ? "paid" : "pending_payment" }));
  const pk = S.pickups;
  const allPickups = [...new Set([...Array(200).keys()].map((i) => `PU-${String(i + 1).padStart(4, "0")}`))].map((id) => { try { return pk.get(id); } catch { return null; } }).filter(Boolean);
  return {
    brand: BRAND_NAME, today: today(), log: S.log.slice(0, 15),
    upi: { vpa: S.cfg.payee_vpa, sample: S.cfg.payee_vpa === SAMPLE_VPA },
    skus: APPROVED_SKUS.map((s) => ({ id: s.id, name: s.name, pack: s.packSizeLabel, price: s.mrpInr, shelf: s.shelfLifeDays, eggless: s.dietary.eggless, contains: s.dietary.contains, recipe: s.coreIngredientsPer10KgDoughBatch })),
    shipping: { threshold: shippingRule.freeShippingAboveInr, flat: shippingFeeFor(1) },
    trends: S.trends, storefront: storefrontTrending(S.trends),
    orders, refunds, metrics: S.wf.metrics(),
    production: { target: PRODUCTION_DAILY_TARGET, perSku: PRODUCTION_TARGET_PER_SKU, records: S.production.map((r) => ({ ...r, variance: variance(r.actualPackets), fulfilled: isFulfilled(r) })) },
    vendors: S.vendors, auctions: S.auctions.map(auctionView),
    reports: S.vendors.flatMap((v) => S.reports.forVendor(v.id)).sort((a, b) => b.id.localeCompare(a.id)), reportRules: { validDays: VALID_DAYS, maxMb: Math.round(MAX_BYTES / 1e6), types: Object.keys(ALLOWED_TYPES) },
    pickups: allPickups.map((p) => ({ ...p, transport: S.transports[p.id] ? { ...S.transports[p.id], next: nextStatuses(S.transports[p.id]) } : null })),
    fleet: S.fleet.all().map((v) => ({ ...v, rangeKm: Math.round(rangeKm(v)) })), depot: DEPOT, plan: S.plan, pins: PINS,
    geofences: JSON.parse(readFileSync(join(ROOT, "config/traccar.geofences.json"), "utf8")).geofences, geofencePending: pendingInputs(JSON.parse(readFileSync(join(ROOT, "config/traccar.geofences.json"), "utf8")).geofences),
    crm: { records, dash: crmDashboard(records, today()), stages: PIPELINE }, demand: trendingDashboard(capturedForDemand, S.trends).demand,
    readiness: READINESS, live: canGoLive(), ownerInputs: [...OWNER_INPUTS], ...teamView, ...CUS.staffView(),
  };
}

const routes = {
  "GET /api/state": () => ({}),
  "POST /api/reset": async () => { await loadTeam(); reset(); },
  "POST /api/deliveries/dispatch": (b) => { need("delivery"); S.deliveries.dispatch(b.order_id, b.van, new Date()); note(`${b.order_id} out for delivery (${b.van})`); CUS.event(b.order_id, "delivery", `Out for delivery (${b.van})`, "out_for_delivery", { van: b.van, code: S.otps[b.order_id] }, { ref: b.van }); },
  "POST /api/deliveries/deliver": (b) => { need("delivery"); S.deliveries.deliver(b.order_id, String(b.code ?? ""), new Date()); note(`${b.order_id} delivered`); CUS.event(b.order_id, "delivery", "Delivered (code checked)", "delivered"); },
  "POST /api/deliveries/fail": (b) => { need("delivery"); S.deliveries.fail(b.order_id, b.reason, new Date()); note(`${b.order_id} not delivered: ${b.reason}`); CUS.event(b.order_id, "delivery", `Not delivered: ${b.reason}`, "delivery_failed", { why: b.reason }); },
  "POST /api/deliveries/retry": (b) => { need("delivery"); S.deliveries.retry(b.order_id, new Date()); note(`${b.order_id} back to packed for another try`); CUS.event(b.order_id, "delivery", "Packed again for another try"); },
  "POST /api/tickets": (b) => { need("tickets"); const t = S.tickets.open({ customer: b.customer, phone: b.phone || undefined, subject: b.subject, channel: b.channel || "phone", order_id: b.order_id || undefined }, new Date()); note(`Ticket ${t.id} opened`); if (t.order_id) CUS.event(t.order_id, "ticket", `Support ticket ${t.id}: ${t.subject}`, null, {}, { ref: t.id }); },
  "POST /api/tickets/assign": (b, u) => { need("tickets"); S.tickets.assign(b.id, b.agent || u.name); note(`${b.id} assigned to ${b.agent || u.name}`); },
  "POST /api/tickets/reply": (b, u) => { need("tickets"); if (!String(b.text ?? "").trim()) throw new Error("write a reply first"); const t = S.tickets.reply(b.id, u.name, b.text, new Date()); note(`${b.id}: reply sent`);
    if (t.order_id) CUS.event(t.order_id, "ticket", `Support replied on ${t.id}`, "ticket_reply", { text: b.text }, { ref: t.id }); },
  "POST /api/tickets/resolve": (b) => { need("tickets"); S.tickets.resolve(b.id, b.note ?? "", new Date()); note(`${b.id} resolved`); },
  "POST /api/tickets/reopen": (b) => { need("tickets"); S.tickets.reopen(b.id, new Date()); note(`${b.id} reopened`); },
  "POST /api/targets": (b) => { const t = Number(b.targetInr); if (!(t >= 0) || !String(b.rep ?? "").trim()) throw new Error("rep and target are required"); S.targets = [...S.targets.filter((x) => !(x.rep === b.rep && x.month === today().slice(0, 7))), { rep: b.rep.trim(), month: today().slice(0, 7), targetInr: t }]; note(`Target set for ${b.rep}`); },
  "POST /api/shop/order": (b, u) => ({ order: shopOrder(b, u?.role === "owner" ? null : u?.name) }),
  "POST /api/search": (b) => { const opts = { ...(b.eggless ? { eggless: true } : {}), ...(b.maxPrice ? { maxPriceInr: Number(b.maxPrice) } : {}) };
    const q = String(b.q ?? "").trim(); const ids = b.millet ? search.milletSearch(q, opts).map((x) => x.id) : q ? search.search(q, opts).map((x) => x.id) : APPROVED_SKUS.filter((s) => (!opts.eggless || s.dietary.eggless) && (!opts.maxPriceInr || s.mrpInr <= opts.maxPriceInr)).map((s) => s.id);
    const mil = Object.fromEntries(search.milletSearch("").map((x) => [x.id, x.millets])); return { hits: ids, millets: mil }; },
  "POST /api/chat": (b) => ({ chat: chat(b.session || "web", String(b.text || "").slice(0, 500)) }),
  "POST /api/chat/reset": (b) => { delete S.chats[b.session || "web"]; },
  "POST /api/payments/manual": (b) => { if (!/^\d{12}$/.test(b.utr ?? "")) throw new Error("the UTR is the 12-digit UPI reference from the bank app"); S.upi.markPaid(b.payment_id, b.utr, "manual"); note(`Payment ${b.payment_id} marked paid by hand (UTR ${b.utr})`); },
  "POST /api/payments/statement": (b) => { const rows = parseStatement(b.csv, S.cfg.ref_prefix); const r = reconcile(S.upi, rows); syncPaid(); note(`Bank statement: ${r.paid.length} paid, ${r.probable.length} to confirm`);
    return { result: { rows: rows.length, paid: r.paid.map((x) => ({ ref: x.payment.ref, order_id: x.payment.order_id, utr: x.row.utr, amount: x.row.credit_paise / 100 })), probable: r.probable.map((x) => ({ why: x.why, payment_id: x.payment.id, ref: x.payment.ref, order_id: x.payment.order_id, utr: x.row.utr, amount: x.row.credit_paise / 100, narration: x.row.narration })), unmatched: r.unmatched.map((x) => ({ narration: x.row.narration, amount: x.row.credit_paise / 100, why: x.why })) } }; },
  "POST /api/refunds/request": (b) => { const o = allOrders().find((x) => x.order_id === b.order_id); if (!o) throw new Error(`no order ${b.order_id}`); if (o.status !== "paid") throw new Error(`${b.order_id} is not paid yet`);
    const r = S.wf.refunds.capture({ order_id: o.order_id, reason: b.reason, ...(b.sku ? { sku: b.sku, quantity: Number(b.qty) || undefined } : {}) }, { order_id: o.order_id, payment_id: o.payment_id, lines: o.items.map((i) => ({ sku: i.sku, quantity: i.qty })) }, "staff", new Date());
    if ("errors" in r) throw new Error(r.errors.join("; ")); note(`Refund ${r.id} requested for ${o.order_id}`); CUS.event(o.order_id, "refund", `Refund request ${r.id}: ${b.reason}`, "refund_requested", { ref: r.id }, { ref: r.id }); },
  "POST /api/refunds/decide": (b) => { if (b.decision === "rejected" && !String(b.note ?? "").trim()) throw new Error("a rejection needs a note for the customer"); S.wf.decideRefund(b.id, b.decision, b.by || "Owner", b.note || ""); note(`Refund ${b.id} ${b.decision}`);
    const rr = S.wf.refunds.queue.find((x) => x.id === b.id); if (rr) CUS.event(rr.order_id, "refund", `Refund ${b.id} ${b.decision}${b.note ? `: ${b.note}` : ""}`, b.decision === "approved" ? "refund_approved" : "refund_rejected", { ref: b.id, why: b.note }, { ref: b.id }); },
  "POST /api/refunds/paid": (b) => { if (!/^\d{12}$/.test(b.utr ?? "")) throw new Error("enter the 12-digit UTR of the refund you sent"); S.wf.refunds.execute(b.id, b.utr); note(`Refund ${b.id} sent (UTR ${b.utr})`);
    const rr = S.wf.refunds.queue.find((x) => x.id === b.id); if (rr) CUS.event(rr.order_id, "refund", `Refund ${b.id} sent (UTR ${b.utr})`, "refund_sent", { ref: b.id, utr: b.utr }, { ref: b.utr }); },
  ...CUS.staffRoutes,
  "POST /api/trends": (b) => { const t = S.trends.find((x) => x.id === b.id); if (!t) throw new Error("unknown trend"); t.approved = !!b.approved; note(`Trend "${t.name}" ${t.approved ? "approved for the shop" : "hidden"}`); },
  "POST /api/production": (b) => { const r = recordFor(b.date || today(), Number(b.actual), Number(b.dispatched) || 0, Number(b.defects) || 0); S.production = [r, ...S.production.filter((x) => x.date !== r.date)]; note(`Production for ${r.date}: ${r.actualPackets} packets`); },
  "POST /api/vendors": (b) => { if (!String(b.name ?? "").trim()) throw new Error("vendor name is required"); const v = { id: `V-${String(S.vendors.length + 1).padStart(3, "0")}`, name: b.name.trim(), materials: b.materials || "", phone: b.phone || "", qualified: !!b.qualified }; S.vendors.push(v); note(`Vendor ${v.name} added`); },
  "POST /api/vendors/qualify": (b) => { const v = S.vendors.find((x) => x.id === b.id); v.qualified = !!b.qualified; note(`${v.name} ${v.qualified ? "qualified" : "not qualified"}`); },
  "POST /api/auctions": (b) => { const qual = S.vendors.filter((v) => v.qualified).map((v) => v.name); if (!String(b.item ?? "").trim()) throw new Error("what is being bought?"); const mins = Math.max(1, Math.min(240, Number(b.minutes) || 15));
    const a = { id: `AU-${String(++S.aseq).padStart(3, "0")}`, qtyKg: Number(b.qtyKg) || 0, startsAt: Date.now(), refused: [], x: new ReverseAuction(`${b.item.trim()}${b.qtyKg ? `, ${b.qtyKg} kg` : ""}`, Date.now(), mins * 60_000, qual) }; a.x.tick(Date.now()); S.auctions.unshift(a); note(`Auction ${a.id} opened: ${a.x.item}`); },
  "POST /api/auctions/bid": (b) => { const a = S.auctions.find((x) => x.id === b.id); try { a.x.bid(b.vendor, Number(b.price), Date.now()); note(`${a.id}: ${b.vendor} bid ₹${b.price}`); } catch (e) { a.refused.unshift({ vendor: b.vendor, price: Number(b.price), why: e.message, at: Date.now() }); throw e; } },
  "POST /api/auctions/end": (b) => { const a = S.auctions.find((x) => x.id === b.id); a.x.closesAt = Math.min(a.x.closesAt, Date.now()); a.x.tick(Date.now()); note(`${a.id} closed by the owner`); },
  "POST /api/auctions/cancel": (b) => { const a = S.auctions.find((x) => x.id === b.id); a.x.cancel(Date.now()); note(`${a.id} cancelled`); },
  "POST /api/reports": (b) => { const r = S.reports.upload({ vendorId: b.vendorId, rawMaterial: b.rawMaterial, batchNo: b.batchNo, labName: b.labName, reportDate: b.reportDate, fileName: b.fileName, sizeBytes: Number(b.sizeBytes), sha256: b.sha256, results: b.results ?? {} }, new Date()); note(`Test report ${r.id} uploaded`); },
  "POST /api/reports/review": (b) => { S.reports.review(b.id, b.decision, b.by || "Quality team", b.note || ""); note(`Test report ${b.id} ${b.decision}`); },
  "POST /api/pickups": (b) => { const v = S.vendors.find((x) => x.name === b.vendor); const pin = PINS[b.pincode]; if (!pin) throw new Error("pick a known pickup area (pincode) — exact vendor locations are an owner input");
    const p = S.pickups.schedule({ vendor: b.vendor, purchaseOrder: b.po, position: { lat: pin[1], lng: pin[2] }, kg: Number(b.kg), window: { date: b.date, start: b.start, end: b.end }, mode: b.mode });
    if (p.mode === "vendor_transport") S.transports[p.id] = startVendorTransport(p, nowIso(), b.vehicleNote || undefined); note(`Pickup ${p.id} booked (${p.mode === "company_fleet" ? "company EV" : "vendor transport"})`); void v; },
  "POST /api/pickups/assign": (b) => { S.pickups.assign(b.id, b.vehicle); note(`${b.id} assigned to ${b.vehicle}`); },
  "POST /api/pickups/collect": (b) => { S.pickups.collect(b.id); note(`${b.id} collected`); },
  "POST /api/pickups/cancel": (b) => { S.pickups.cancel(b.id); note(`${b.id} cancelled`); },
  "POST /api/transport/advance": (b) => { S.transports[b.id] = advanceVendorTransport(S.transports[b.id], b.status, nowIso()); if (b.status === "delivered") try { S.pickups.collect(b.id); } catch {} note(`${b.id}: vendor transport ${b.status.replace("_", " ")}`); },
  "POST /api/fleet/plan": async (b) => ({ plan: await planDay(b.date || today()) }),
  "POST /api/crm": (b) => { if (!String(b.name ?? "").trim()) throw new Error("name is required"); if (S.crm.some((r) => r.name === b.name.trim())) throw new Error("already in the CRM"); S.crm.push({ kind: b.kind, name: b.name.trim(), status: b.status || "Open", pipeline_stage: b.stage || "New", next_follow_up: b.follow || undefined, source: b.source || "Other" }); note(`CRM: ${b.name} added`); },
  "POST /api/crm/update": (b) => { let r = S.crm.find((x) => x.name === b.name); if (!r) { r = leadsFromChatbot(S.wf.events, S.crm).find((x) => x.name === b.name); if (!r) throw new Error("unknown record"); S.crm.push(r); } if (b.stage) r.pipeline_stage = b.stage; if (b.follow !== undefined) r.next_follow_up = b.follow || undefined; note(`CRM: ${r.name} → ${r.pipeline_stage}`); },
  "POST /api/settings/upi": (b) => { const v = String(b.vpa ?? "").trim(); if (!isVpa(v)) throw new Error("a UPI ID looks like name@bank"); settings.upi_vpa = v; writeFileSync(SETTINGS, JSON.stringify(settings, null, 2)); S.cfg.payee_vpa = v; note("Company UPI ID saved (new payment links use it)"); },
};

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const json = (res, code, obj, headers = {}) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(JSON.stringify(obj)); };
await loadTeam();
reset();
createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const key = `${req.method} ${url.pathname}`;
  if (url.pathname.startsWith("/api/")) {
    let body = {}, raw = ""; const max = url.pathname === "/api/public/screenshot" ? 9e6 : 2e6;
    if (req.method === "POST") { for await (const c of req) { raw += c; if (raw.length > max) break; } try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; } }
    // the customers' shop app: no staff login (an order is reached with its id + access token)
    if (url.pathname === "/api/paytm/callback" && req.method === "POST") { const r = await CUS.paytmCallback(raw); res.writeHead(r.code, { "content-type": "text/plain" }); res.end(r.body); return; }
    if (url.pathname.startsWith("/api/public/")) {
      const h = CUS.publicRoutes[key]; if (!h) return json(res, 404, { ok: false, error: "unknown action" });
      try { return json(res, 200, { ok: true, ...((await h(body, req.socket.remoteAddress ?? "")) ?? {}) }); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    }
    const token = cookieOf(req); const user = ACC.fromToken(token);
    try {
      if (key === "GET /api/auth/me") return json(res, 200, { ok: true, user: ACC.public(user), roles: ROLES, firstRun: ACC.users.length === 0 });
      if (key === "POST /api/auth/register") { const u = ACC.register(body); note(`New account: ${u.name} (${ROLES[u.role].label})${u.status === "pending" ? " — waiting for approval" : ""}`); return json(res, 200, { ok: true, user: u }); }
      if (key === "POST /api/auth/login") { const r = ACC.login(body.login, body.password); return json(res, 200, { ok: true, user: r.user }, { "set-cookie": setCookie(r.token, 12 * 3600) }); }
      if (key === "POST /api/auth/logout") { ACC.logout(token); return json(res, 200, { ok: true }, { "set-cookie": setCookie("", 0) }); }
    } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
    if (!user) return json(res, 401, { ok: false, auth: true, error: "please log in" });
    if (key === "POST /api/users/decide") { if (user.role !== "owner") return json(res, 403, { ok: false, error: "only the owner manages accounts" }); try { const u = ACC.decide(body.id, body); note(`Account ${u.name}: ${u.status}, ${ROLES[u.role].label}`); } catch (e) { return json(res, 400, { ok: false, error: e.message, state: view(user) }); } return json(res, 200, { ok: true, state: view(user) }); }
    if (key === "GET /api/claims/image") { if (!["owner", "finance", "support"].includes(user.role)) return json(res, 403, { ok: false, error: "finance only" }); try { const im = CUS.claimImage(url.searchParams.get("id")); if (!im) throw new Error("no image"); res.writeHead(200, { "content-type": im.type, "cache-control": "private, no-store" }); res.end(im.buf); } catch (e) { json(res, 404, { ok: false, error: e.message }); } return; }
    if (!routes[key]) return json(res, 404, { ok: false, error: "unknown action" });
    if (!allowed(user.role, key)) return json(res, 403, { ok: false, error: `the ${ROLES[user.role].label} cannot do this`, state: view(user) });
    try { const r = (await routes[key](body, user)) ?? {}; return json(res, 200, { ok: true, ...r, state: view(user) }); }
    catch (e) { return json(res, 400, { ok: false, error: e.message, state: view(user) }); }
  }
  let f = join(ROOT, "apps/console/public", url.pathname.replace(/\.\./g, ""));
  if (url.pathname.endsWith("/")) f = join(f, "index.html");
  else if (existsSync(f) && !extname(f)) { res.writeHead(302, { location: url.pathname + "/" }); res.end(); return; }
  if (existsSync(f)) { res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream", ...(f.endsWith("sw.js") ? { "service-worker-allowed": "/m/" } : {}) }); res.end(readFileSync(f)); return; }
  res.writeHead(404); res.end("not found");
}).listen(port, host, () => console.log(`Oat & Ember console: http://${host}:${port}   team app: http://${host}:${port}/m/${host === "127.0.0.1" ? "   (this Mac only; --host 0.0.0.0 lets phones on the same Wi-Fi in)" : ""}`));
