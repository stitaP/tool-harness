// The customers' side of the console server: the shop app's public API (no staff login), Paytm Dynamic QR and status
// checks, payment screenshots read by the local OCR, free order updates, and one timeline per order ID across workflows.
//
// Customers reach their order with the order ID plus a random access token the shop app keeps (never the phone number alone).
import { randomBytes, timingSafeEqual } from "node:crypto";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

export async function installCustomer(ctx) {
  const { ROOT, DATA, M, getS, shopOrder, allOrders, syncPaid, note } = ctx;
  const { Paytm, paytmConfigFromEnv, POLL_AT_S } = await M("src/modules/paytm.ts");
  const { OrderHub, customerStage } = await M("src/modules/orderHub.ts");
  const { Notifier, notifyCfgFromEnv, messageFor } = await M("src/modules/notify.ts");
  const { ClaimDesk, checkClaim } = await M("src/modules/payClaims.ts");
  const { APPROVED_SKUS } = await M("src/catalog.ts");
  const paytmCfg = paytmConfigFromEnv();
  const paytm = paytmCfg ? new Paytm(paytmCfg) : null;
  const notifyCfg = notifyCfgFromEnv();
  const OCR_URL = process.env.OCR_URL || "http://127.0.0.1:4511/utr";
  const SCREENS = join(DATA, "screens"); mkdirSync(SCREENS, { recursive: true });
  const SHOP_PHONE = process.env.SHOP_WHATSAPP || "";   // the shop's own WhatsApp number for free customer-started chats (owner input)

  /** Called from reset(): the per-run parts of the state. */
  function fresh(S) {
    S.hub = new OrderHub(); S.claims = new ClaimDesk(); S.notify = new Notifier(notifyCfg); S.access = {}; S.qr = {}; S.paidSeen = new Set();
  }
  const S = () => getS();
  /** One event on an order's timeline, and the matching customer update on the free channels. */
  function event(orderId, kind, text, msgKind, extra = {}, opts = {}) {
    try { S().hub.add(orderId, kind, text, opts); } catch { return; }
    if (msgKind) { const o = allOrders().find((x) => x.order_id === orderId); if (o) S().notify.send(orderId, messageFor(msgKind, o, extra)).catch(() => {}); }
  }
  /** After any payment change: every newly paid order gets its timeline entry, update, and its screenshot claim settled. */
  function afterPaid() {
    for (const o of allOrders()) {
      if (o.pay.status !== "paid" || S().paidSeen.has(o.order_id)) continue;
      S().paidSeen.add(o.order_id);
      event(o.order_id, "paid", `Payment received${o.pay.utr ? ` (UTR ${o.pay.utr})` : ""}`, "paid", { utr: o.pay.utr }, { ref: o.pay.utr });
      for (const c of S().claims.open().filter((c) => c.order_id === o.order_id)) {
        const how = c.utr && c.utr === o.pay.utr ? "same UTR as the payment" : "order paid another way";
        S().claims.decide(c.id, "confirmed", "system", how, "auto");
      }
    }
  }
  const token = () => randomBytes(18).toString("base64url");
  const sameToken = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  function access(body) {
    const id = String(body.order_id ?? "").toUpperCase();
    if (!sameToken(S().access[id], body.token)) throw new Error("order not found");   // same answer for a wrong id or token
    const o = allOrders().find((x) => x.order_id === id); if (!o) throw new Error("order not found");
    return o;
  }

  // ── Paytm Dynamic QR, or the plain UPI QR when Paytm is not set up yet ──
  async function payFor(o) {
    const q = S().qr[o.order_id] ?? (S().qr[o.order_id] = { attempts: [], shownAt: null });
    if (paytm) {
      const fresh = !q.qrData || Date.now() - q.shownAt > 9.5 * 60_000;   // Paytm's QR lives 10 minutes
      if (fresh && o.pay.status !== "paid") {
        const pid = q.attempts.length ? `${o.order_id}-R${q.attempts.length + 1}` : o.order_id;   // Paytm refuses a repeated orderId
        try {
          const r = await paytm.createQr(pid, o.total, { phone: o.phone });
          q.attempts.push(pid); q.qrData = r.qrData; q.shownAt = Date.now(); q.error = null;
          S().hub.link(o.order_id, "paytm_order", pid);
        } catch (e) { q.error = e.message; }
      }
      if (q.qrData) return { kind: "paytm", qrData: q.qrData, expiresAt: new Date(q.shownAt + 10 * 60_000).toISOString(), pollAt: POLL_AT_S, ref: q.attempts.at(-1) };
    }
    return { kind: "upi", qrData: o.pay.link, ref: o.pay.ref, expiresAt: o.pay.expires_at, note: paytm ? `Paytm QR unavailable (${q.error}); this UPI QR pays the same account.` : undefined };
  }
  /** "Did it go through?" Paytm's status for every QR of the order; a confirmed success marks the order paid. */
  async function check(o) {
    if (o.pay.status === "paid") return { state: "paid" };
    if (!paytm) return { state: "unknown", why: "Automatic confirmation needs the Paytm business API. Upload the payment screenshot, or we match it on the bank statement." };
    const q = S().qr[o.order_id];
    for (const pid of q?.attempts ?? []) {
      const st = await paytm.status(pid, o.total);
      if (st.state === "paid") {
        const utr = st.bankTxnId || st.txnId;
        try { S().upi.markPaid(o.payment_id, utr, "paytm", Math.round(o.total * 100)); } catch (e) { return { state: "error", why: e.message }; }
        S().hub.link(o.order_id, "paytm_txn", st.txnId); note(`${o.order_id} paid on Paytm (txn ${st.txnId})`); syncPaid(); afterPaid();
        return { state: "paid", txnId: st.txnId, utr };
      }
      if (st.state === "error" && st.amountOk === false) return { state: "error", why: st.message };
      if (st.state === "failed") return { state: "failed", why: st.message || "Paytm says the payment failed" };
    }
    return { state: "pending" };
  }

  // ── OCR of a payment screenshot (the local PP-OCRv6 service, or a one-off run of the script) ──
  async function ocr(buf) {
    try {
      const r = await fetch(OCR_URL, { method: "POST", body: buf, signal: AbortSignal.timeout(20000) });
      if (r.ok) return r.json();
    } catch { /* service not running: run the script once */ }
    const tmp = join(SCREENS, `ocr-${Date.now()}.img`); writeFileSync(tmp, buf);
    const py = join(ROOT, "services/utr-ocr/.venv/bin/python");
    return new Promise((res, rej) => {
      const p = spawn(existsSync(py) ? py : "python3", [join(ROOT, "services/utr-ocr/ocr.py"), tmp]); let out = "", err = "";
      p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
      p.on("close", (code) => { try { res(JSON.parse(out)); } catch { rej(new Error(`the screenshot reader failed (${code}): ${err.slice(-200)}`)); } });
    });
  }
  const MAGIC = [["png", [0x89, 0x50, 0x4e, 0x47]], ["jpg", [0xff, 0xd8, 0xff]], ["webp", [0x52, 0x49, 0x46, 0x46]]];
  async function screenshot(o, dataUrl) {
    const b64 = String(dataUrl ?? "").replace(/^data:image\/[a-z]+;base64,/, "");
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 1000) throw new Error("choose the screenshot image first");
    if (buf.length > 6e6) throw new Error("the image is too large (6 MB at most)");
    const ext = MAGIC.find(([, m]) => m.every((v, i) => buf[i] === v))?.[0]; if (!ext) throw new Error("upload a PNG, JPG or WEBP screenshot");
    const r = await ocr(buf);
    if (r.error) throw new Error(`could not read the image: ${r.error}`);
    const used = new Set([...S().claims.claims.filter((c) => c.order_id !== o.order_id && c.state !== "rejected").map((c) => c.utr).filter(Boolean),
      ...allOrders().filter((x) => x.order_id !== o.order_id && x.pay.utr).map((x) => x.pay.utr)]);
    const problems = checkClaim(r, o, used, S().cfg.payee_vpa?.includes("sample") ? undefined : S().cfg.payee_vpa);
    const c = S().claims.add(o.order_id, r, "", problems);
    c.image = `${c.id}.${ext}`; writeFileSync(join(SCREENS, c.image), buf);
    event(o.order_id, "screenshot", `Payment screenshot ${c.id}: UTR ${r.utr ?? "not found"}${problems.length ? ` — ${problems.length} problem(s)` : ""}`, "claim", {}, { ref: c.id });
    if (r.utr) S().hub.link(o.order_id, "utr_claimed", r.utr);
    note(`${o.order_id}: payment screenshot ${c.id} (UTR ${r.utr ?? "?"}) waits for finance`);
    let auto = null;
    if (paytm && !problems.length) { auto = await check(o); }   // Paytm can confirm it at once
    return { claim: { id: c.id, utr: c.utr, amount: c.amount, status: c.screen_status, problems, state: S().claims.get(c.id).state }, auto, lines: r.lines?.slice(0, 20) };
  }

  // ── the customer's view of an order ──
  function customerView(o) {
    const d = S().deliveries?.list().find((x) => x.order_id === o.order_id) ?? null;
    const refunds = S().wf.refunds.queue.filter((r) => r.order_id === o.order_id).map((r) => ({ id: r.id, status: r.status, reason: r.reason, note: r.note }));
    const tickets = S().tickets ? S().tickets.list().filter((t) => t.order_id === o.order_id).map((t) => ({ id: t.id, subject: t.subject, status: t.status, replies: (t.messages ?? []).map((x) => ({ by: x.by, text: x.text, at: x.at })) })) : [];
    const stage = customerStage(o, d, refunds.at(-1));
    return {
      order_id: o.order_id, created_at: o.created_at, items: o.items, subtotal: o.subtotal, shipping: o.shipping, total: o.total, fulfilment: o.fulfilment, name: o.name, pincode: o.pincode,
      paid: o.pay.status === "paid", utr: o.pay.utr, stage, delivery: d ? { status: d.status, van: d.van, code: ["out_for_delivery", "packed", "failed"].includes(d.status) ? S().otps[o.order_id] : undefined } : null,
      timeline: S().hub.timeline(o.order_id, { publicOnly: true }), refunds, tickets,
      claims: S().claims.forOrder(o.order_id).map((c) => ({ id: c.id, at: c.at, utr: c.utr, amount: c.amount, state: c.state, problems: c.problems, note: c.note })),
      updates: S().notify.forOrder(o.order_id).filter((m) => m.channel === "inapp").map((m) => ({ at: m.at, text: m.text })),
      channels: S().notify.channels(), shopWhatsapp: SHOP_PHONE ? `https://wa.me/91${SHOP_PHONE.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(`Hi, about my order ${o.order_id}`)}` : null,
      telegram: notifyCfg.telegramBot ? S().notify.telegramLink(o.order_id, S().access[o.order_id].slice(0, 16).replace(/[^A-Za-z0-9_-]/g, "x")) : null,
    };
  }

  const hits = new Map();   // light rate limit on new orders: 20 an hour per address
  function limit(ip) { const now = Date.now(), l = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000); if (l.length >= 20) throw new Error("too many orders from this network; please try again later"); l.push(now); hits.set(ip, l); }

  const publicRoutes = {
    "GET /api/public/catalog": () => {
      const st = S();
      return { brand: "Oat & Ember Bakes", skus: APPROVED_SKUS.map((s) => ({ id: s.id, name: s.name, pack: s.packSizeLabel, price: s.mrpInr, shelf: s.shelfLifeDays, eggless: s.dietary.eggless, contains: s.dietary.contains, millets: s.millets ?? undefined })),
        trending: st.trends.filter((t) => t.approved).slice(0, 4).map((t) => ({ name: t.name, cookie: t.our_cookie ?? t.ourCookie ?? null })), shipping: ctx.shipping(), paytm: !!paytm,
        updates: Object.fromEntries(Object.entries(st.notify.channels()).map(([k, v]) => [k, { on: v.on, free: v.free }])) };
    },
    "POST /api/public/order": async (b, ip) => {
      limit(ip);
      const o0 = shopOrder({ lines: b.lines, name: b.name, phone: b.phone, pincode: b.pincode, fulfilment: b.fulfilment === "pickup" ? "pickup" : "delivery" }, null, b.app ? "app" : "web");
      const tk = token(); S().access[o0.order_id] = tk;
      const email = String(b.email ?? "").trim(); if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("that email address does not look right");
      S().notify.setContact({ order_id: o0.order_id, phone: o0.phone, email: email || undefined, whatsapp: !!b.whatsapp });
      const o = allOrders().find((x) => x.order_id === o0.order_id);
      const pay = await payFor(o);
      S().notify.send(o.order_id, messageFor("placed", o, {})).catch(() => {});   // shopOrder() already put "placed" on the timeline
      event(o.order_id, "payment", pay.kind === "paytm" ? `Paytm QR ${pay.ref} shown` : `UPI QR shown (reference ${pay.ref})`, null, {}, { ref: pay.ref });
      return { order_id: o.order_id, token: tk, pay, order: customerView(o) };
    },
    "POST /api/public/track": (b) => { const o = access(b); return { order: customerView(o) }; },
    "POST /api/public/pay": async (b) => { const o = access(b); return { pay: o.pay.status === "paid" ? null : await payFor(o), order: customerView(o) }; },
    "POST /api/public/check": async (b) => { const o = access(b); const r = await check(o); return { check: r, order: customerView(allOrders().find((x) => x.order_id === o.order_id)) }; },
    "POST /api/public/screenshot": async (b) => { const o = access(b); if (o.pay.status === "paid") throw new Error("this order is already paid"); const r = await screenshot(o, b.image); return { ...r, order: customerView(allOrders().find((x) => x.order_id === o.order_id)) }; },
    "POST /api/public/updates": (b) => { const o = access(b); const email = String(b.email ?? "").trim(); if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("that email address does not look right");
      S().notify.setContact({ order_id: o.order_id, ...(email ? { email } : {}), whatsapp: !!b.whatsapp }); return { order: customerView(o) }; },
    "POST /api/public/help": (b) => { const o = access(b); const text = String(b.text ?? "").trim(); if (text.length < 3) throw new Error("tell us what went wrong");
      if (!S().tickets) throw new Error("support desk is not available"); const t = S().tickets.open({ customer: o.name, phone: o.phone, subject: text.slice(0, 140), channel: "app", order_id: o.order_id }, new Date());
      event(o.order_id, "ticket", `Support ticket ${t.id}: ${text.slice(0, 80)}`, null, {}, { ref: t.id }); note(`${t.id} opened by the customer for ${o.order_id}`); return { order: customerView(o) }; },
    "POST /api/public/refund": (b) => { const o = access(b); if (o.pay.status !== "paid") throw new Error("only a paid order can be refunded");
      const r = S().wf.refunds.capture({ order_id: o.order_id, reason: String(b.reason ?? "") }, { order_id: o.order_id, payment_id: o.payment_id, lines: o.items.map((i) => ({ sku: i.sku, quantity: i.qty })) }, "customer-app", new Date());
      if ("errors" in r) throw new Error(r.errors.join("; "));
      event(o.order_id, "refund", `Refund request ${r.id}: ${b.reason}`, "refund_requested", { ref: r.id }, { ref: r.id }); note(`Refund ${r.id} requested by the customer for ${o.order_id}`);
      return { order: customerView(o) }; },
  };

  /** Paytm's S2S callback (form fields). Only a valid checksum for a known order of the right amount marks it paid. */
  async function paytmCallback(raw) {
    if (!paytm) return { code: 404, body: "paytm not configured" };
    const params = Object.fromEntries(new URLSearchParams(raw));
    if (!paytm.verifyCallback(params)) return { code: 400, body: "checksum mismatch" };
    const oid = String(params.ORDERID ?? "").replace(/-R\d+$/, "");
    const o = allOrders().find((x) => x.order_id === oid);
    if (!o) return { code: 404, body: "unknown order" };
    if (params.STATUS === "TXN_SUCCESS" && o.pay.status !== "paid") {
      const st = await paytm.status(params.ORDERID, o.total);   // ask Paytm again rather than trusting the callback alone
      if (st.state === "paid") { try { S().upi.markPaid(o.payment_id, st.bankTxnId || st.txnId, "paytm", Math.round(o.total * 100)); S().hub.link(o.order_id, "paytm_txn", st.txnId); syncPaid(); afterPaid(); } catch {} }
    }
    return { code: 200, body: "OK" };
  }

  /** Staff side: finance confirms or rejects a screenshot claim; confirming records the payment with the claimed UTR. */
  const staffRoutes = {
    "POST /api/claims/decide": (b, u) => {
      const c = S().claims.get(b.id); const o = allOrders().find((x) => x.order_id === c.order_id);
      if (b.decision === "confirmed") {
        if (!o) throw new Error("order not found");
        if (o.pay.status !== "paid") S().upi.markPaid(o.payment_id, c.utr ?? "", "screenshot", Math.round(o.total * 100));
        S().claims.decide(c.id, "confirmed", u.name, b.note || "", "finance"); note(`${c.id} confirmed by ${u.name}: ${c.order_id} paid (UTR ${c.utr})`);
        event(c.order_id, "claim_confirmed", `Finance confirmed screenshot ${c.id}`, null, {}, { by: u.name }); syncPaid(); afterPaid();
      } else {
        S().claims.decide(c.id, "rejected", u.name, b.note || "", "finance"); note(`${c.id} rejected by ${u.name}`);
        event(c.order_id, "claim_rejected", `Screenshot ${c.id} not accepted: ${b.note}`, "claim_rejected", { why: b.note }, { by: u.name });
      }
    },
    "POST /api/orders/check-paytm": async (b) => { const o = allOrders().find((x) => x.order_id === b.order_id); if (!o) throw new Error("order not found"); return { check: await check(o) }; },
  };
  function claimImage(id) { const c = S().claims.get(id); const f = join(SCREENS, c.image); return existsSync(f) ? { buf: readFileSync(f), type: c.image.endsWith("png") ? "image/png" : c.image.endsWith("webp") ? "image/webp" : "image/jpeg" } : null; }
  /** What the staff screens add: per-order timeline and links, open claims, update channels, Paytm status. */
  function staffView() {
    const st = S();
    return {
      claims: st.claims.claims.slice(0, 50), hub: Object.fromEntries(allOrders().map((o) => [o.order_id, { timeline: st.hub.timeline(o.order_id), linked: st.hub.linked(o.order_id), messages: st.notify.forOrder(o.order_id).length }])),
      channels: st.notify.channels(), paytm: paytm ? { on: true, host: paytmCfg.host, mid: paytmCfg.mid.replace(/.(?=.{4})/g, "•") } : { on: false },
    };
  }
  // Telegram: read the bot's messages every 5 s (free; only when a bot token is set)
  if (notifyCfg.telegramToken) setInterval(() => { S().notify.pollTelegram().then((l) => l.forEach((oid) => S().hub.add(oid, "message", "Customer joined Telegram updates"))).catch(() => {}); }, 5000);

  return { fresh, event, afterPaid, publicRoutes, staffRoutes, paytmCallback, claimImage, staffView, customerView };
}
