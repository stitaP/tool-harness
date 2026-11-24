// Runs the company's real modules and saves what they return, so the videos show real behaviour, not made-up numbers.
// Sample customers, vendors and places are marked "sample"; owner-pending facts stay "pending".
import { writeFileSync } from "node:fs";
const R = (p) => import(new URL(`../${p}`, import.meta.url));

const cat = await R("src/catalog.ts");
const skus = Object.values(cat).filter((v) => v && v.id && v.mrpInr).sort((a, b) => a.id.localeCompare(b.id));
const { BRAND_NAME } = await R("src/brand.ts");
const search = await R("src/lib/search.ts");
const trending = JSON.parse((await import("node:fs")).readFileSync(new URL("../src/data/trending.json", import.meta.url), "utf8"));
const checkout = await R("src/modules/checkout.ts");
const upi = await R("src/modules/upi.ts");
const st = await R("src/modules/statement.ts");
const intake = await R("packages/chatbot/src/schemas/order-intake.ts");
const { ReverseAuction } = await R("src/modules/auction.ts");
const tr = await R("src/modules/testReports.ts");
const prod = await R("src/lib/dailyProduction.ts");

const out = { brand: BRAND_NAME, skus: skus.map((s) => ({ id: s.id, name: s.name, pack: s.packSizeLabel, mrp: s.mrpInr, shelf: s.shelfLifeDays, contains: s.dietary.contains, eggless: s.dietary.eggless, recipe: s.coreIngredientsPer10KgDoughBatch })) };
out.production = { daily: prod.PRODUCTION_DAILY_TARGET, perSku: prod.PRODUCTION_TARGET_PER_SKU, skus: prod.PRODUCTION_APPROVED_SKU_COUNT };

// shop: millet search, trends, shipping
out.search = {
  millet: search.milletSearch(""),
  ragi: search.search("ragi").map((s) => s.name),
  under215: search.search("millet", { maxPriceInr: 215 }).map((s) => s.name),
};
out.trends = trending.trends.map((t) => ({ name: t.name, region: t.region, rank: t.rank, approved: t.approved, ours: t.matches_sku.map((id) => skus.find((s) => s.id === id)?.name).filter(Boolean) }));
out.shipping = [450, 599, 640, 1290].map((total) => ({ total, fee: checkout.shippingFeeFor(total), free: checkout.isFreeShipping(total) }));

// chatbot: a good order and one where the model tries to set the price
const good = intake.validateOrderIntake({ sku: "SKU-001", quantity: 3, fulfilment: "delivery", pincode: "530017", customer_name: "Lakshmi (sample)", phone: "9876543210" }, "chat-001");
const bad = intake.validateOrderIntake({ sku: "SKU-003", quantity: 2, fulfilment: "delivery", customer_name: "Ravi (sample)", phone: "98765", price: 99 }, "chat-002");
out.chatbot = { good, bad, tools: intake.CHATBOT_TOOLS.map((t) => t.function.name) };

// UPI: order reference, link, bank statement match
const cfg = { payee_vpa: "sample.owner@testbank", payee_name: BRAND_NAME, ref_prefix: "CC", link_valid_hours: 24, amount_match_window_hours: 48 };
const start = new Date("2026-11-23T10:00:00+05:30");
const p = new upi.UpiDirectProvider(cfg, () => start);
const order1 = upi.orderRef("CC", 42), order2 = upi.orderRef("CC", 43);
const pay1 = p.createIntent(order1, 66000), pay2 = p.createIntent(order2, 50000);
const csv = `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
23/11/26,UPI-LAKSHMI-${pay1.ref.replace(/-/g, "")}-612345678901,612345678901,23/11/26,,660.00,10660.00
23/11/26,UPI-RAVI KUMAR-COOKIES-698765432109,698765432109,23/11/26,,500.00,11160.00`;
const rows = st.parseStatement(csv, "CC");
const rec = st.reconcile(p, rows);
out.upi = { order1, order2, link: pay1.link, ref1: pay1.ref, ref2: pay2.ref, rows: rows.map((r) => ({ date: r.date, amount: r.amount ?? r.amount_inr ?? r.credit, narration: r.narration, utr: r.utr, refs: r.refs })),
  result: { paid: rec.paid.length, probable: rec.probable.length, unmatched: rec.unmatched.length, stillPending: rec.stillPending.length }, raw: rec };

// auction: real reverse-auction rules
const t0 = Date.parse("2026-11-23T11:00:00+05:30");
const a = new ReverseAuction("Sprouted ragi flour, 500 kg (sample)", t0, 15 * 60_000, ["Vizag Millets Co (sample)", "Araku Grains (sample)", "Godavari Agro (sample)"]);
a.tick(t0);
const plan = [[1, "Vizag Millets Co (sample)", 62], [3, "Araku Grains (sample)", 61], [5, "Godavari Agro (sample)", 60.5], [6, "Vizag Millets Co (sample)", 60.3], [8, "Araku Grains (sample)", 59.5], [11, "Godavari Agro (sample)", 59], [14, "Vizag Millets Co (sample)", 58.5], [15.5, "Araku Grains (sample)", 58]];
const bids = [];
for (const [min, v, price] of plan) {
  try { const b = a.bid(v, price, t0 + min * 60_000); bids.push({ min, vendor: v, price, ok: true, closesAt: (a.closesAt - t0) / 60_000 }); }
  catch (e) { bids.push({ min, vendor: v, price, ok: false, error: e.message }); }
}
try { a.bid("Unknown Traders", 50, t0 + 4 * 60_000); } catch (e) { bids.push({ min: 4, vendor: "Unknown Traders", price: 50, ok: false, error: e.message }); }
a.tick(t0 + 40 * 60_000);
out.auction = { item: a.item, rules: a.rules, bids, result: a.result(), events: a.events?.length };

// vendor test report upload
const today = new Date("2026-11-23");
out.testReports = {
  ok: tr.validateUpload({ vendorId: "V-007", rawMaterial: "Sprouted ragi flour", batchNo: "RG-1123", labName: "NABL lab (sample)", reportDate: "2026-11-10", fileName: "ragi-RG-1123.pdf", sizeBytes: 420_000, sha256: "a".repeat(64), results: { moisture: "9.8%", aflatoxin: "<5 ppb" } }, today),
  bad: tr.validateUpload({ vendorId: "V-009", rawMaterial: "Cocoa powder", batchNo: "", labName: "Lab (sample)", reportDate: "2026-02-01", fileName: "report.exe", sizeBytes: 90_000_000, sha256: "", results: {} }, today),
  validDays: tr.VALID_DAYS, maxMb: tr.MAX_BYTES / 1e6, types: Object.keys(tr.ALLOWED_TYPES),
};

writeFileSync(new URL("./out/data.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ skus: out.skus.length, search: out.search, shipping: out.shipping, chatbot: { good: out.chatbot.good.ok, bad: out.chatbot.bad }, upi: { ...out.upi, raw: undefined }, auction: { result: out.auction.result, bids: out.auction.bids }, testReports: out.testReports }, null, 1));
