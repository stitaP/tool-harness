// Oat & Ember shop: browse and buy cookies, pay by UPI QR, upload the payment screenshot, follow the order.
// Orders this browser placed are remembered locally (order id + access token) so "My orders" works without an account.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ART = { "SKU-001": ["🍫", "#f3e1d0"], "SKU-002": ["🍪", "#f6e7cf"], "SKU-003": ["🧁", "#f7dfe3"], "SKU-004": ["🥭", "#fde9c4"], "SKU-005": ["🍯", "#f8e6c2"], "SKU-006": ["🍓", "#fbe0e0"] };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let CAT = null, cart = store.get("cc_cart", {}), filt = { q: "", eggless: false, under: false }, poll = null;
const saveCart = () => { store.set("cc_cart", cart); const n = Object.values(cart).reduce((a, b) => a + b, 0); $("#cartN").textContent = n; renderBigCart(); };
const myOrders = () => store.get("cc_orders", []);
const remember = (id, token) => store.set("cc_orders", [{ id, token, at: Date.now() }, ...myOrders().filter((o) => o.id !== id)].slice(0, 30));
const tokenOf = (id) => myOrders().find((o) => o.id === id)?.token;
function toast(msg, kind = "") { const t = document.createElement("div"); t.className = "toast " + kind; t.textContent = msg; $("#toast").appendChild(t); setTimeout(() => t.remove(), kind === "err" ? 5500 : 3200); }
async function api(path, body) {
  const r = await fetch("/api/public/" + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error || "something went wrong"); return j;
}
const inr = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const sku = (id) => CAT.skus.find((s) => s.id === id);
function totals() {
  const sub = Object.entries(cart).reduce((a, [id, q]) => a + (sku(id)?.price ?? 0) * q, 0);
  return { sub, ship: sub === 0 || sub > CAT.shipping.threshold ? 0 : CAT.shipping.flat };
}

// ── home: catalogue ──
function home() {
  const shown = CAT.skus.filter((s) => (!filt.eggless || s.eggless) && (!filt.under || s.price < 250) && (!filt.q || (s.name + " " + (s.contains || []).join(" ")).toLowerCase().includes(filt.q.toLowerCase())));
  $("#page").innerHTML = `
    <section class="hero"><h1>Millet cookies, baked fresh in Vizag</h1>
      <p>Ragi, jowar and foxtail millet cookies with jaggery. Order here, pay by UPI, and follow your order until it reaches your door.</p>
      <div class="chips">${CAT.trending.map((t) => `<span class="chip">🔥 ${esc(t.name)}</span>`).join("")}<span class="chip">🌾 Millets &amp; jaggery</span><span class="chip">🚚 Free delivery above ${inr(CAT.shipping.threshold)}</span></div></section>
    <div class="tools"><input id="q" placeholder="Search cookies, e.g. ragi, mango" value="${esc(filt.q)}" aria-label="Search cookies">
      <button class="chip ${filt.eggless ? "on" : ""}" id="fEgg">Eggless</button><button class="chip ${filt.under ? "on" : ""}" id="fUnder">Under ₹250</button></div>
    <div class="grid">${shown.map((s) => { const q = cart[s.id] || 0, [em, bg] = ART[s.id] ?? ["🍪", "#f3e1d0"]; return `
      <article class="card prod"><div class="art" style="background:${bg}">${em}</div><div class="body">
        <h3>${esc(s.name)}</h3><div class="meta">${esc(s.pack)} · stays fresh ${s.shelf} days</div>
        <div class="tags">${s.eggless ? '<span class="tag">Eggless</span>' : ""}${(s.contains || []).length ? `<span class="tag warn">Contains ${esc(s.contains.join(", "))}</span>` : ""}</div>
        <div class="buy"><span class="price">${inr(s.price)}</span>${q ? `<div class="qty"><button data-dec="${s.id}" aria-label="One less">−</button><span>${q}</span><button data-inc="${s.id}" aria-label="One more">+</button></div>` : `<button class="add" data-inc="${s.id}">Add</button>`}</div>
      </div></article>`; }).join("") || '<div class="empty">No cookies match. Clear the search or filters.</div>'}</div>`;
  $("#q").oninput = (e) => { filt.q = e.target.value; const pos = e.target.selectionStart; home(); $("#q").focus(); $("#q").setSelectionRange(pos, pos); };
  $("#fEgg").onclick = () => { filt.eggless = !filt.eggless; home(); };
  $("#fUnder").onclick = () => { filt.under = !filt.under; home(); };
  document.querySelectorAll("[data-inc]").forEach((b) => (b.onclick = () => { cart[b.dataset.inc] = (cart[b.dataset.inc] || 0) + 1; saveCart(); home(); }));
  document.querySelectorAll("[data-dec]").forEach((b) => (b.onclick = () => { cart[b.dataset.dec]--; if (cart[b.dataset.dec] <= 0) delete cart[b.dataset.dec]; saveCart(); home(); }));
}
function renderBigCart() {
  let el = $("#bigCart"); if (!el) { el = document.createElement("div"); el.id = "bigCart"; el.className = "bigcart"; document.body.appendChild(el); }
  const n = Object.values(cart).reduce((a, b) => a + b, 0);
  el.classList.toggle("show", n > 0 && (location.hash === "" || location.hash === "#/"));
  if (CAT && n) { const t = totals(); el.innerHTML = `<button class="btn pri wide" id="bigGo">View cart · ${n} pack${n > 1 ? "s" : ""} · ${inr(t.sub + t.ship)}</button>`; $("#bigGo").onclick = openCart; }
}

// ── cart and checkout (a sheet) ──
const sheet = (html) => { $("#sheetIn").innerHTML = '<div class="grab"></div>' + html; $("#sheet").classList.add("open"); };
const closeSheet = () => $("#sheet").classList.remove("open");
$("#sheet").onclick = (e) => { if (e.target.id === "sheet") closeSheet(); };
function openCart() {
  const ids = Object.keys(cart);
  if (!ids.length) { sheet('<h2>Your cart</h2><div class="empty">Your cart is empty.</div><button class="btn wide" id="cx">Browse cookies</button>'); $("#cx").onclick = closeSheet; return; }
  const t = totals(), left = Math.max(0, CAT.shipping.threshold + 1 - t.sub);
  sheet(`<h2>Your cart</h2><div>${ids.map((id) => `<div class="line"><span>${ART[id]?.[0] ?? "🍪"} ${esc(sku(id).name)}<br><span class="small muted">${inr(sku(id).price)} × ${cart[id]}</span></span><div class="qty"><button data-cdec="${id}">−</button><span>${cart[id]}</span><button data-cinc="${id}">+</button></div></div>`).join("")}</div>
    ${t.ship ? `<div class="small muted">Add ${inr(left)} more for free delivery</div><div class="progress"><i style="width:${Math.min(100, (100 * t.sub) / CAT.shipping.threshold)}%"></i></div>` : '<div class="note ok">Free delivery on this order</div>'}
    <div class="sum"><div><span>Cookies</span><span>${inr(t.sub)}</span></div><div><span>Delivery</span><span>${t.ship ? inr(t.ship) : "Free"}</span></div><div class="tot"><span>Total</span><span>${inr(t.sub + t.ship)}</span></div></div>
    <button class="btn pri wide" id="toCheckout">Checkout</button>`);
  document.querySelectorAll("[data-cinc]").forEach((b) => (b.onclick = () => { cart[b.dataset.cinc]++; saveCart(); openCart(); }));
  document.querySelectorAll("[data-cdec]").forEach((b) => (b.onclick = () => { cart[b.dataset.cdec]--; if (cart[b.dataset.cdec] <= 0) delete cart[b.dataset.cdec]; saveCart(); openCart(); if (location.hash === "" || location.hash === "#/") home(); }));
  $("#toCheckout").onclick = checkout;
}
function checkout() {
  const me = store.get("cc_me", {}); let ful = me.fulfilment || "delivery";
  const draw = () => { sheet(`<h2>Checkout</h2><div class="form">
      <label>Your name<input id="cName" autocomplete="name" value="${esc(me.name || "")}"></label>
      <label>Mobile number<input id="cPhone" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile" value="${esc(me.phone || "")}"></label>
      <div class="seg" role="tablist"><button class="${ful === "delivery" ? "on" : ""}" data-f="delivery">🚚 Delivery</button><button class="${ful === "pickup" ? "on" : ""}" data-f="pickup">🏠 Pickup from our kitchen</button></div>
      ${ful === "delivery" ? `<label>Delivery pincode<input id="cPin" inputmode="numeric" maxlength="6" placeholder="e.g. 530017" value="${esc(me.pincode || "")}"></label>` : ""}
      <label>Email for order updates (optional)<input id="cEmail" type="email" autocomplete="email" value="${esc(me.email || "")}"></label>
      <p class="small muted">Updates come free on this page${CAT.updates.telegram.on ? ", on Telegram" : ""} and by email. You pay by UPI after placing the order.</p>
      <button class="btn pri wide" id="place">Place order · ${inr(totals().sub + (ful === "delivery" ? totals().ship : 0))}</button></div>`);
    document.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { Object.assign(me, read()); ful = b.dataset.f; draw(); }));
    $("#place").onclick = place; };
  const read = () => ({ name: $("#cName").value.trim(), phone: $("#cPhone").value.trim(), pincode: $("#cPin")?.value.trim() ?? me.pincode, email: $("#cEmail").value.trim() });
  async function place() {
    const f = read(); const b = $("#place"); b.disabled = true; b.textContent = "Placing your order…";
    try {
      const r = await api("order", { lines: Object.entries(cart).map(([sku, qty]) => ({ sku, qty })), name: f.name, phone: f.phone, pincode: ful === "delivery" ? f.pincode : "", fulfilment: ful, email: f.email, app: matchMedia("(display-mode: standalone)").matches });
      store.set("cc_me", { ...f, fulfilment: ful }); remember(r.order_id, r.token); cart = {}; saveCart(); closeSheet();
      location.hash = `#/order/${r.order_id}`; toast(`Order ${r.order_id} placed`, "ok");
    } catch (e) { toast(e.message, "err"); b.disabled = false; b.textContent = "Place order"; }
  }
  draw();
}

// ── one order: pay, screenshot, follow ──
const STEPS = ["Placed", "Paid", "On the way", "Delivered"];
async function orderPage(id) {
  const token = tokenOf(id);
  if (!token) { $("#page").innerHTML = `<div class="card sec"><h2>Order ${esc(id)}</h2><p class="muted">This order was placed on another phone or browser. Open the order link from that device, or contact us with the order number.</p><a class="btn" href="#/">Back to the shop</a></div>`; return; }
  let o, pay = null;
  try { const r = await api("pay", { order_id: id, token }); o = r.order; pay = r.pay; } catch (e) { $("#page").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  draw();
  function draw() {
    const step = o.stage.step;
    const open = !o.paid;
    $("#page").innerHTML = `<div class="order">
      <div style="display:grid;gap:14px">
        <section class="card sec"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><h2>Order ${esc(o.order_id)}</h2><span class="small muted">${new Date(o.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span></div>
          <div class="steps">${STEPS.map((s, i) => `<div class="${step >= i + 1 && step < 5 ? "on" : ""}"><i></i>${s}</div>`).join("")}</div>
          <div class="note ${o.stage.step >= 2 ? "ok" : "warn"}"><b>${esc(o.stage.label)}</b></div>
          ${o.delivery?.code && o.delivery.status !== "delivered" ? `<div><div class="small muted">Your delivery code — give it to the driver only when you have your cookies</div><div class="code">${esc(o.delivery.code)}</div></div>` : ""}</section>
        ${open ? payCard() : `<section class="card sec"><h2>Payment</h2><div class="note ok">Paid ${inr(o.total)}${o.utr ? ` · UTR <span class="mono">${esc(o.utr)}</span>` : ""}</div></section>`}
        <section class="card sec"><h2>Your cookies</h2>${o.items.map((i) => `<div class="line"><span>${ART[i.sku]?.[0] ?? "🍪"} ${esc(i.name)} × ${i.qty}</span><span>${inr(i.qty * i.price)}</span></div>`).join("")}
          <div class="sum"><div><span>Delivery</span><span>${o.shipping ? inr(o.shipping) : o.fulfilment === "pickup" ? "Pickup" : "Free"}</span></div><div class="tot"><span>Total</span><span>${inr(o.total)}</span></div></div></section>
      </div>
      <div style="display:grid;gap:14px">
        <section class="card sec"><h2>Updates</h2>
          <div class="feed">${o.timeline.slice().reverse().map((e) => `<div><time>${new Date(e.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</time>${esc(e.text)}</div>`).join("") || '<div class="muted">No updates yet.</div>'}</div>
          ${o.telegram ? `<a class="btn wide" href="${esc(o.telegram)}" target="_blank" rel="noopener">✈️ Get updates on Telegram (free)</a>` : ""}
          ${o.shopWhatsapp ? `<a class="btn wide" href="${esc(o.shopWhatsapp)}" target="_blank" rel="noopener">💬 Chat with us on WhatsApp</a>` : ""}
          <div class="form"><label>Email me the updates<input id="uEmail" type="email" placeholder="you@example.com"></label><button class="btn" id="uSave">Save</button></div></section>
        <section class="card sec"><h2>Need help?</h2><div class="form"><textarea id="hText" rows="2" placeholder="Tell us what went wrong"></textarea><button class="btn" id="hGo">Send to support</button></div>
          ${o.tickets.map((t) => `<div class="small"><b>${esc(t.id)}</b> · ${esc(t.status)} — ${esc(t.subject)}${t.replies.map((r) => `<div class="muted">↳ ${esc(r.by)}: ${esc(r.text)}</div>`).join("")}</div>`).join("")}
          ${o.paid ? `<details><summary class="small">Ask for a refund</summary><div class="form" style="margin-top:8px"><textarea id="rText" rows="2" placeholder="What was wrong with the order?"></textarea><button class="btn" id="rGo">Request refund</button></div></details>` : ""}
          ${o.refunds.map((r) => `<div class="note ${/reject/.test(r.status) ? "err" : "warn"}">Refund ${esc(r.id)}: ${esc(r.status)}${r.note ? ` — ${esc(r.note)}` : ""}</div>`).join("")}</section>
      </div></div>`;
    if (open && pay) {
      if (window.QRCode) new QRCode($("#qr"), { text: pay.qrData, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
      $("#checkBtn").onclick = () => check(true);
      wireDrop();
    }
    $("#uSave").onclick = async () => { try { o = (await api("updates", { order_id: id, token, email: $("#uEmail").value })).order; toast("Saved — updates will come by email", "ok"); } catch (e) { toast(e.message, "err"); } };
    $("#hGo").onclick = async () => { try { o = (await api("help", { order_id: id, token, text: $("#hText").value })).order; toast("Sent to our support team", "ok"); draw(); } catch (e) { toast(e.message, "err"); } };
    if ($("#rGo")) $("#rGo").onclick = async () => { try { o = (await api("refund", { order_id: id, token, reason: $("#rText").value })).order; toast("Refund request recorded", "ok"); draw(); } catch (e) { toast(e.message, "err"); } };
  }
  function payCard() {
    const lastClaim = o.claims[0];
    return `<section class="card sec"><h2>Pay ${inr(o.total)} by UPI</h2>
      <div class="qrbox"><div id="qr" aria-label="UPI QR code"></div><div class="amount" style="color:#2a1d14">${inr(o.total)}</div><div class="small" style="color:#6b5646">Scan with Paytm, PhonePe, GPay or any UPI app</div></div>
      <a class="btn wide" href="${esc(pay?.qrData ?? "#")}">📱 Open my UPI app</a>
      ${pay?.note ? `<div class="note warn">${esc(pay.note)}</div>` : ""}
      <button class="btn ok wide" id="checkBtn">I have paid — check</button><div id="checkMsg"></div>
      <div class="small muted" style="text-align:center">or</div>
      <label class="drop" id="drop"><input type="file" id="shot" accept="image/png,image/jpeg,image/webp" hidden><span style="font-size:26px">🧾</span><b>Upload the payment screenshot</b><span class="small muted">The success screen from your UPI app. We read the UTR from it — no typing needed.</span><img id="shotPrev" hidden alt="Your screenshot"></label>
      <div id="shotMsg">${lastClaim ? claimNote(lastClaim) : ""}</div></section>`;
  }
  function claimNote(c) {
    if (c.state === "confirmed") return `<div class="note ok">Payment confirmed (UTR <span class="mono">${esc(c.utr)}</span>).</div>`;
    if (c.state === "rejected") return `<div class="note err">We could not accept screenshot ${esc(c.id)}: ${esc(c.note)}</div>`;
    return c.problems.length ? `<div class="note err">We read UTR <b class="mono">${esc(c.utr ?? "—")}</b>${c.amount ? ` and ${inr(c.amount)}` : ""}, but: ${c.problems.map(esc).join("; ")}. Please check and upload again.</div>`
      : `<div class="note ok">Got it — UTR <b class="mono">${esc(c.utr)}</b>, ${inr(c.amount)}. Our finance team is confirming it; this page updates by itself.</div>`;
  }
  function wireDrop() {
    const d = $("#drop"), inp = $("#shot");
    const take = async (file) => {
      if (!file) return;
      if (file.size > 6e6) { toast("That image is over 6 MB", "err"); return; }
      const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
      $("#shotPrev").src = url; $("#shotPrev").hidden = false; $("#shotMsg").innerHTML = '<div class="note warn">Reading the UTR from your screenshot…</div>';
      try { const r = await api("screenshot", { order_id: id, token, image: url }); o = r.order; $("#shotMsg").innerHTML = claimNote({ ...r.claim, state: r.auto?.state === "paid" ? "confirmed" : r.claim.state }); if (o.paid) { toast("Payment confirmed", "ok"); draw(); } }
      catch (e) { $("#shotMsg").innerHTML = `<div class="note err">${esc(e.message)}</div>`; }
    };
    inp.onchange = () => take(inp.files[0]);
    d.ondragover = (e) => { e.preventDefault(); d.classList.add("over"); }; d.ondragleave = () => d.classList.remove("over");
    d.ondrop = (e) => { e.preventDefault(); d.classList.remove("over"); take(e.dataTransfer.files[0]); };
  }
  async function check(byHand) {
    try {
      const r = await api("check", { order_id: id, token }); o = r.order;
      const m = r.check.state === "paid" ? '<div class="note ok">Payment received. Thank you!</div>' : r.check.state === "pending" ? '<div class="note warn">Not received yet. UPI can take a minute — we keep checking.</div>'
        : r.check.state === "unknown" ? `<div class="note warn">${esc(r.check.why)}</div>` : `<div class="note err">${esc(r.check.why || "The payment did not go through.")}</div>`;
      if (o.paid) { toast("Payment received", "ok"); draw(); return; }
      if (byHand && $("#checkMsg")) $("#checkMsg").innerHTML = m;
    } catch (e) { if (byHand) toast(e.message, "err"); }
  }
  // follow the order: Paytm's schedule while the QR is fresh, then every 20 s
  clearInterval(poll); const started = Date.now(); const at = pay?.pollAt ?? []; let k = 0;
  poll = setInterval(async () => {
    if (!location.hash.startsWith(`#/order/${id}`)) { clearInterval(poll); return; }
    const s = (Date.now() - started) / 1000;
    if (!o.paid && pay?.kind === "paytm" && k < at.length && s >= at[k]) { k++; await check(false); return; }
    if (Math.round(s) % 20 === 0) { try { const before = JSON.stringify([o.stage, o.timeline.length, o.claims.map((c) => c.state)]); o = (await api("track", { order_id: id, token })).order; if (JSON.stringify([o.stage, o.timeline.length, o.claims.map((c) => c.state)]) !== before) { if (o.paid) pay = null; draw(); } } catch {} }
  }, 1000);
}

function ordersPage() {
  const l = myOrders();
  $("#page").innerHTML = `<h2 style="font:700 22px 'Space Grotesk',Inter">My orders</h2>${l.length ? `<div class="olist">${l.map((o) => `<a href="#/order/${esc(o.id)}"><div class="card"><b>${esc(o.id)}</b><span class="small muted">${new Date(o.at).toLocaleDateString("en-IN")} ›</span></div></a>`).join("")}</div>` : '<div class="empty">Orders you place on this phone appear here.</div>'}`;
}

function route() {
  closeSheet(); renderBigCart(); window.scrollTo(0, 0);
  const h = location.hash;
  const m = h.match(/^#\/order\/((?:WEB|APP|CB)-\d{5})/);
  if (m) return orderPage(m[1]);
  if (h === "#/orders") return ordersPage();
  home();
}
$("#cartBtn").onclick = openCart;
window.addEventListener("hashchange", route);
(async () => {
  try { CAT = await api("catalog"); } catch (e) { $("#page").innerHTML = `<div class="empty">The shop is not reachable right now. ${esc(e.message)}</div>`; return; }
  for (const id of Object.keys(cart)) if (!sku(id)) delete cart[id];
  saveCart(); route();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/shop/sw.js").catch(() => {});
})();
