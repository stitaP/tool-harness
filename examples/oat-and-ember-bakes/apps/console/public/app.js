// Oat & Ember console — screens. Every action goes to the server, which runs the company's own modules.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const rs = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const t2 = (iso) => iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";
const COOKIE = { "SKU-001": "🍫", "SKU-002": "🍪", "SKU-003": "🧁", "SKU-004": "🥭", "SKU-005": "🍯", "SKU-006": "🍓" };
let ST = null, cart = {}, chatMsgs = [], showTools = true, lastRec = null, orderFilter = "all", shopHits = null, shopMil = {}, map = null, playTimer = null;
const session = "web-" + Math.random().toString(36).slice(2, 8);

const PAGES = [
  ["Overview"], ["dashboard", "📊", "Dashboard"],
  ["Selling"], ["shop", "🛍️", "Shop front"], ["chat", "💬", "Chat orders"], ["orders", "🧾", "Orders"], ["payments", "💳", "Payments"], ["refunds", "↩️", "Refunds"], ["trends", "🔥", "Trends"],
  ["Making"], ["production", "🏭", "Production"],
  ["Buying"], ["vendors", "🤝", "Vendors"], ["auctions", "📉", "Auctions"], ["reports", "🧪", "Lab reports"], ["pickups", "📦", "Pickups"],
  ["Delivery"], ["fleet", "🚐", "Fleet & routes"],
  ["Customers"], ["crm", "👥", "CRM"],
  ["Owner"], ["settings", "⚙️", "Settings"],
];

function toast(msg, kind = "") { const t = document.createElement("div"); t.className = "toast " + kind; t.textContent = msg; $("#toast").appendChild(t); setTimeout(() => t.remove(), kind === "err" ? 5200 : 3000); }
async function api(path, body = {}, okMsg) {
  const r = await fetch("/api/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json(); if (j.auth) { signIn(); return null; } if (j.state) ST = j.state;
  if (!j.ok) { toast(j.error, "err"); render(); return null; }
  if (okMsg) toast(okMsg, "ok");
  render(); return j;
}
async function load() {
  const j = await (await fetch("/api/state")).json();
  if (j.auth) return signIn();
  ST = j.state; render();
}
// The console needs an account. New people register in the team app (/m/); the owner approves them there.
function signIn() {
  $("#nav").style.display = "none"; $("#title").textContent = "Sign in"; $("#crumb").textContent = "Oat & Ember console";
  $("#page").innerHTML = `<div class="card" style="max-width:440px"><h2>Sign in</h2><div class="form" style="grid-template-columns:1fr">
    <label>Mobile number or email<input id="liLogin" autocomplete="username"></label><label>Password<input id="liPass" type="password" autocomplete="current-password"></label>
    <button class="btn pri" id="liGo">Sign in</button></div><p class="small muted">No account yet? Register in the <a href="/m/">team app</a>. The first account becomes the owner; the owner approves everyone else.</p></div>`;
  const go = async () => { const r = await (await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: $("#liLogin").value, password: $("#liPass").value }) })).json();
    if (!r.ok) return toast(r.error, "err"); $("#nav").style.display = ""; load(); };
  $("#liGo").onclick = go; $("#liPass").onkeydown = (e) => { if (e.key === "Enter") go(); };
}
function go(p) { location.hash = "#/" + p; }
window.addEventListener("hashchange", () => { closeDrawer(); render(); });
const page = () => (location.hash.replace("#/", "") || "dashboard").split("?")[0];

function counts() {
  return { orders: ST.orders.filter((o) => o.status === "pending_payment").length, refunds: ST.refunds.filter((r) => r.status === "pending_approval" || r.status === "approved").length,
    reports: ST.reports.filter((r) => r.status === "pending_review").length, auctions: ST.auctions.filter((a) => a.state === "open").length, payments: ST.orders.filter((o) => o.pay.status === "created").length };
}
function renderMenu() {
  const c = counts(), cur = page();
  $("#menu").innerHTML = PAGES.map((p) => p.length === 1 ? `<div class="grp">${p[0]}</div>` : `<a href="#/${p[0]}" id="nav-${p[0]}" class="${cur === p[0] ? "on" : ""}"><span>${p[1]}</span>${p[2]}${c[p[0]] ? `<span class="n">${c[p[0]]}</span>` : ""}</a>`).join("");
}
function render() {
  if (!ST) return;
  const p = page(), def = PAGES.find((x) => x[0] === p) ?? PAGES[1];
  renderMenu(); $("#title").textContent = def[2]; $("#crumb").textContent = "Console · " + (PAGES.slice(0, PAGES.indexOf(def)).reverse().find((x) => x.length === 1)?.[0] ?? "");
  $("#today").textContent = ST.today; $("#upiBadge").hidden = !ST.upi.sample;
  const fn = VIEWS[p] ?? VIEWS.dashboard;
  clearInterval(playTimer);
  if (map) { map.remove(); map = null; }
  $("#page").innerHTML = fn.html(); fn.wire?.();
}
function openDrawer(title, html, wire) { $("#dTitle").textContent = title; $("#dBody").innerHTML = html; $("#drawer").classList.add("open"); wire?.(); }
function closeDrawer() { $("#drawer").classList.remove("open"); }
$("#dClose").onclick = closeDrawer;
const statusBadge = (s) => ({ pending_payment: '<span class="badge warn">Awaiting payment</span>', paid: '<span class="badge ok">Paid</span>', created: '<span class="badge warn">Awaiting payment</span>', refunded: '<span class="badge blue">Refunded</span>', partially_refunded: '<span class="badge blue">Part refunded</span>',
  pending_approval: '<span class="badge warn">Waiting for approval</span>', approved: '<span class="badge blue">Approved — send money</span>', rejected: '<span class="badge err">Rejected</span>', pending_review: '<span class="badge warn">Waiting for review</span>', accepted: '<span class="badge ok">Accepted</span>',
  open: '<span class="badge ok">Live</span>', closed: '<span class="badge">Closed</span>', cancelled: '<span class="badge err">Cancelled</span>', scheduled: '<span class="badge warn">Scheduled</span>', assigned: '<span class="badge blue">Van assigned</span>', collected: '<span class="badge ok">Collected</span>' })[s] ?? `<span class="badge">${esc(s)}</span>`;

const VIEWS = {};
// ---------------- Dashboard ----------------
VIEWS.dashboard = {
  html() {
    const paid = ST.orders.filter((o) => o.status === "paid" || o.pay.status.includes("refund")), waiting = ST.orders.filter((o) => o.status === "pending_payment");
    const prod = ST.production.records[0], c = counts(), maxD = Math.max(1, ...ST.demand.map((d) => d.packs));
    return `<div class="grid g4">
      <div class="card kpi" id="kpiOrders"><div class="l">Orders</div><div class="v">${ST.orders.length}</div><div class="s muted">${ST.orders.filter((o) => o.source === "chatbot").length} from chat · ${ST.orders.filter((o) => o.source === "shop").length} from the shop</div></div>
      <div class="card kpi" id="kpiPaid"><div class="l">Paid sales</div><div class="v">${rs(paid.reduce((a, o) => a + o.total, 0))}</div><div class="s muted">${paid.length} paid orders</div></div>
      <div class="card kpi" id="kpiWaiting"><div class="l">Awaiting payment</div><div class="v">${waiting.length}</div><div class="s muted">${rs(waiting.reduce((a, o) => a + o.total, 0))} to collect</div></div>
      <div class="card kpi" id="kpiRefunds"><div class="l">Refunds to act on</div><div class="v">${c.refunds}</div><div class="s muted">every refund needs a person</div></div>
    </div>
    <div class="grid g4">
      <div class="card kpi"><div class="l">Last production day</div><div class="v">${prod ? prod.actualPackets : "—"}<span class="muted" style="font-size:18px"> / ${ST.production.target}</span></div><div class="s">${prod ? (prod.fulfilled ? '<span class="badge ok">target met</span>' : `<span class="badge warn">${prod.variance > 0 ? "+" : ""}${prod.variance} vs target</span>`) : ""}</div></div>
      <div class="card kpi"><div class="l">Live auctions</div><div class="v">${c.auctions}</div><div class="s muted">${ST.vendors.filter((v) => v.qualified).length} qualified vendors</div></div>
      <div class="card kpi"><div class="l">Lab reports to review</div><div class="v">${c.reports}</div><div class="s muted">valid ${ST.reportRules.validDays} days</div></div>
      <div class="card kpi"><div class="l">Vans</div><div class="v">${ST.fleet.length}</div><div class="s muted">${ST.plan ? `today: ${ST.plan.km} km planned` : "routes not planned yet"}</div></div>
    </div>
    <div class="card"><h2>Quick actions</h2><div class="row">
      <button class="btn pri" id="qaShop">🛍️ New shop order</button><button class="btn" id="qaChat">💬 Take a chat order</button><button class="btn" id="qaStatement">💳 Match bank statement</button>
      <button class="btn" id="qaProd">🏭 Log production</button><button class="btn" id="qaAuction">📉 Start an auction</button><button class="btn" id="qaRoutes">🚐 Plan today's routes</button></div></div>
    <div class="grid g2">
      <div class="card"><h2>Cookie demand</h2><div class="bars">${ST.demand.map((d) => `<div class="b"><span>${esc(d.name)}</span><span class="t"><i style="width:${(100 * d.packs) / maxD}%"></i></span><b>${d.packs}</b></div>`).join("") || '<div class="empty">No orders yet</div>'}</div><p class="small muted">Packs ordered, from shop and chat orders.</p></div>
      <div class="card"><h2>Activity</h2><div class="feed">${ST.log.map((l) => `<div><time>${t2(l.at)}</time>${esc(l.msg)}</div>`).join("")}</div></div>
    </div>
    ${ST.live.live ? "" : `<div class="note" id="liveNote">Live payments are off until ${ST.live.missing.length} go-live items are done — see <a href="#/settings">Settings</a>. Everything runs on this Mac with sample data.</div>`}`;
  },
  wire() { $("#qaShop").onclick = () => go("shop"); $("#qaChat").onclick = () => go("chat"); $("#qaStatement").onclick = () => go("payments"); $("#qaProd").onclick = () => go("production"); $("#qaAuction").onclick = () => go("auctions"); $("#qaRoutes").onclick = () => go("fleet"); },
};

// ---------------- Shop front ----------------
const cartLines = () => Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => ({ ...ST.skus.find((s) => s.id === id), qty: q }));
const fee = (sub) => sub > ST.shipping.threshold ? 0 : ST.shipping.flat;
VIEWS.shop = {
  html() {
    const lines = cartLines(), sub = lines.reduce((a, l) => a + l.qty * l.price, 0), ful = $("#coFul")?.value ?? "delivery", ship = lines.length && ful === "delivery" ? fee(sub) : 0;
    const shown = ST.skus.filter((s) => !shopHits || shopHits.includes(s.id));
    const left = Math.max(0, ST.shipping.threshold + 1 - sub);
    return `<div class="note info">This is the customer's shop front. Orders placed here appear in <a href="#/orders">Orders</a> with a UPI payment link.</div>
    ${ST.storefront.length ? `<div class="card" id="trendStrip"><h2>🔥 Trending worldwide</h2><div class="row">${ST.storefront.map((t) => `<span class="chip">${esc(t.title)} → ${esc(t.ourCookies.join(", "))}</span>`).join("")}</div></div>` : ""}
    <div class="grid g32">
      <div class="grid">
        <div class="card"><div class="row"><input id="shopSearch" placeholder="Search cookies — try “ragi”, “millet”, “mango”" style="flex:1;min-width:260px">
          <label class="row small"><input type="checkbox" id="fMillet"> Millet only</label><label class="row small"><input type="checkbox" id="fEggless"> Eggless</label>
          <select id="fMax"><option value="">Any price</option><option value="200">Up to ₹200</option><option value="215">Up to ₹215</option><option value="250">Up to ₹250</option></select>
          <button class="btn" id="shopGo">Search</button><button class="btn ghost" id="shopClear">Clear</button></div>
          ${shopHits ? `<p class="small muted" id="shopCount">${shown.length} cookie${shown.length === 1 ? "" : "s"} found</p>` : ""}</div>
        <div class="shopgrid">${shown.map((s) => `<div class="prod" id="prod-${s.id}"><div class="pic">${COOKIE[s.id]}</div><b>${esc(s.name)}</b>
          <div>${(shopMil[s.id] ?? []).map((m) => `<span class="tag mil">${esc(m)}</span>`).join("")}${s.eggless ? '<span class="tag eg">100% eggless</span>' : ""}</div>
          <div class="small muted">${esc(s.pack)} · ${s.shelf} days · contains ${esc(s.contains.join(", "))}</div>
          <div class="row"><span class="price">${rs(s.price)}</span><span class="sp"></span><div class="qty"><button class="btn sm" data-minus="${s.id}">−</button><input id="q-${s.id}" value="${cart[s.id] || 1}"><button class="btn sm" data-plus="${s.id}">+</button></div></div>
          <button class="btn pri" id="add-${s.id}" data-add="${s.id}">Add to cart</button></div>`).join("") || '<div class="empty">No cookie matches. Try another word.</div>'}</div>
      </div>
      <div class="card cart" id="cart"><h2>🛒 Cart <span class="sp"></span><span class="badge">${lines.reduce((a, l) => a + l.qty, 0)} packs</span></h2>
        ${lines.map((l) => `<div class="line"><span>${l.qty} × ${esc(l.name)}</span><span>${rs(l.qty * l.price)} <button class="btn sm ghost" data-rm="${l.id}" title="Remove">✕</button></span></div>`).join("") || '<div class="empty">The cart is empty. Add cookies from the left.</div>'}
        ${lines.length ? `<div style="margin-top:10px"><div class="tot"><span>Subtotal</span><span>${rs(sub)}</span></div><div class="tot"><span>Shipping</span><span id="shipFee">${ful === "pickup" ? "pickup — free" : ship ? rs(ship) : "free"}</span></div>
          ${ful === "delivery" && left > 0 ? `<div class="small muted" id="freeHint">Add ${rs(left)} more for free delivery</div><div class="progress"><i style="width:${Math.min(100, (100 * sub) / (ST.shipping.threshold + 1))}%"></i></div>` : ful === "delivery" ? '<div class="small" style="color:var(--leaf)">✓ Free delivery on orders above ₹' + ST.shipping.threshold + "</div>" : ""}
          <div class="tot big"><span>Total</span><span id="cartTotal">${rs(sub + ship)}</span></div></div>
          <h3 style="margin:16px 0 8px">Checkout</h3><div class="form">
            <label>Name<input id="coName" placeholder="Customer name"></label><label>Mobile<input id="coPhone" placeholder="10-digit mobile"></label>
            <label>Delivery or pickup<select id="coFul"><option value="delivery" ${ful === "delivery" ? "selected" : ""}>Delivery</option><option value="pickup" ${ful === "pickup" ? "selected" : ""}>Pickup at kitchen</option></select></label>
            <label>Pincode<input id="coPin" placeholder="e.g. 530017" ${ful === "pickup" ? "disabled" : ""}></label>
            <button class="btn pri full" id="placeOrder">Place order and get UPI link</button></div>` : ""}
      </div></div>`;
  },
  wire() {
    $$("[data-plus]").forEach((b) => b.onclick = () => { const i = $("#q-" + b.dataset.plus); i.value = Math.min(50, (+i.value || 0) + 1); });
    $$("[data-minus]").forEach((b) => b.onclick = () => { const i = $("#q-" + b.dataset.minus); i.value = Math.max(1, (+i.value || 1) - 1); });
    $$("[data-add]").forEach((b) => b.onclick = () => { const id = b.dataset.add; cart[id] = (cart[id] || 0) + Math.max(1, Math.min(50, +$("#q-" + id).value || 1)); toast(`Added to cart: ${ST.skus.find((s) => s.id === id).name}`, "ok"); keepForm(() => render()); });
    $$("[data-rm]").forEach((b) => b.onclick = () => { delete cart[b.dataset.rm]; keepForm(() => render()); });
    const doSearch = async () => { const r = await fetch("/api/search", { method: "POST", body: JSON.stringify({ q: $("#shopSearch").value, millet: $("#fMillet").checked, eggless: $("#fEggless").checked, maxPrice: $("#fMax").value }) }).then((x) => x.json()); shopHits = r.hits; shopMil = r.millets; keepForm(() => render()); };
    $("#shopGo").onclick = doSearch; $("#shopSearch").onkeydown = (e) => { if (e.key === "Enter") doSearch(); };
    $("#shopClear").onclick = () => { shopHits = null; $("#shopSearch").value = ""; $("#fMillet").checked = $("#fEggless").checked = false; $("#fMax").value = ""; render(); };
    if ($("#coFul")) $("#coFul").onchange = () => keepForm(() => render());
    if ($("#placeOrder")) $("#placeOrder").onclick = async () => {
      const j = await api("shop/order", { lines: cartLines().map((l) => ({ sku: l.id, qty: l.qty })), name: $("#coName").value, phone: $("#coPhone").value, pincode: $("#coPin").value, fulfilment: $("#coFul").value }, "Order placed");
      if (j) { cart = {}; render(); orderDrawer(j.order.order_id); }
    };
    if (!Object.keys(shopMil).length) fetch("/api/search", { method: "POST", body: "{}" }).then((x) => x.json()).then((r) => { shopMil = r.millets; if (page() === "shop") keepForm(() => render()); });
  },
};
// keep typed form values across a re-render
function keepForm(fn) { const v = {}; $$("#page input, #page select, #page textarea").forEach((e) => { if (e.id) v[e.id] = e.type === "checkbox" ? e.checked : e.value; }); fn(); for (const [id, x] of Object.entries(v)) { const e = document.getElementById(id); if (e && !/^q-/.test(id)) { if (e.type === "checkbox") e.checked = x; else e.value = x; } } }

// ---------------- Order drawer (QR, mark paid, refund) ----------------
function orderDrawer(id) {
  const o = ST.orders.find((x) => x.order_id === id); if (!o) return;
  openDrawer(`Order ${o.order_id}`, `<div class="row">${statusBadge(o.status === "paid" && o.pay.status !== "paid" ? o.pay.status : o.status)}<span class="badge">${{ chatbot: "💬 chat", web: "🌐 website", app: "📱 app" }[o.source] ?? "🛍️ shop"}</span><span class="badge">${o.fulfilment === "pickup" ? "Pickup" : "Delivery · " + esc(o.pincode)}</span></div>
    <div><b>${esc(o.name)}</b> · <span class="mono">${esc(o.phone)}</span></div>
    <table><tr><th>Cookie</th><th>Qty</th><th class="right">Amount</th></tr>${o.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.qty}</td><td class="right">${rs(i.qty * i.price)}</td></tr>`).join("")}
      <tr><td colspan="2">Shipping</td><td class="right">${o.shipping ? rs(o.shipping) : "free"}</td></tr><tr><td colspan="2"><b>Total (GST included)</b></td><td class="right"><b>${rs(o.total)}</b></td></tr></table>
    <div class="card"><h2>UPI payment</h2><div class="qrwrap"><div id="qr"></div><div class="small"><div>Reference <b class="mono">${esc(o.pay.ref)}</b></div><div>Status: ${statusBadge(o.pay.status)}</div>${o.pay.utr ? `<div>UTR <span class="mono">${esc(o.pay.utr)}</span></div>` : ""}
      <div class="muted">Pays to ${esc(ST.upi.vpa)}${ST.upi.sample ? " (sample)" : ""}</div><button class="btn sm" id="copyLink" style="margin-top:8px">Copy payment link</button></div></div></div>
    ${o.pay.status === "created" ? `<div class="card"><h2>Mark paid by hand</h2><p class="small muted">Use this when the customer shows the payment in their UPI app. Enter the 12-digit UTR.</p><div class="row"><input id="utrIn" placeholder="12-digit UTR" style="flex:1"><button class="btn ok" id="markPaid">Mark paid</button></div></div>` : ""}
    ${(ST.claims ?? []).some((c) => c.order_id === o.order_id) ? claimsCard(ST.claims.filter((c) => c.order_id === o.order_id)) : ""}
    ${timelineCard(o)}
    ${o.status === "paid" ? `<div class="card"><h2>Request a refund</h2><div class="row"><input id="rfReason" placeholder="Reason, e.g. pack arrived broken" style="flex:1"><button class="btn danger" id="rfReq">Request refund</button></div><p class="small muted">It goes to Refunds and waits for a person's approval.</p></div>` : ""}`,
  () => {
    if (window.QRCode) new QRCode($("#qr"), { text: o.pay.link, width: 150, height: 150 });
    $("#copyLink").onclick = () => { navigator.clipboard?.writeText(o.pay.link).catch(() => {}); toast("Payment link copied", "ok"); };
    if ($("#markPaid")) $("#markPaid").onclick = async () => { if (await api("payments/manual", { payment_id: o.payment_id, utr: $("#utrIn").value.trim() }, `${o.order_id} marked paid`)) orderDrawer(o.order_id); };
    wireClaims();
    if ($("#rfReq")) $("#rfReq").onclick = async () => { if (await api("refunds/request", { order_id: o.order_id, reason: $("#rfReason").value }, "Refund request sent for approval")) orderDrawer(o.order_id); };
  });
}

// ---------------- Chat orders ----------------
VIEWS.chat = {
  html() {
    const last = [...chatMsgs].reverse().find((m) => m.who === "bot" && /Order (CB|WEB)-\d+/.test(m.text));
    return `<div class="note info">Demo assistant: it follows simple rules to read the message. The small open-source model the owners choose plugs in here and makes the same two tool calls — <b>capture_order</b> and <b>capture_refund</b>. The model never sets prices or moves money.</div>
    <div class="grid g32"><div class="card chatbox"><h2>Customer chat <span class="sp"></span><label class="row small"><input type="checkbox" id="showTools" ${showTools ? "checked" : ""}> Show tool calls</label><button class="btn sm" id="chatNew">New conversation</button></h2>
      <div class="msgs" id="msgs">${chatMsgs.filter((m) => showTools || m.who !== "tool").map((m) => `<div class="msg ${m.who}">${m.who === "tool" ? "⚙ " : ""}${esc(m.text)}</div>`).join("") || '<div class="empty">Type as a customer would, e.g. “I want 3 packs of ragi chocolate delivered to 530017”.</div>'}</div>
      <div class="chips">${["I want 3 packs of ragi chocolate delivered to 530017", "My name is Lakshmi, 9876543210", "2 strawberry cookies, I will pick up", "I want a refund for CB-00001, the pack was broken"].map((c) => `<span class="chip" data-chip="${esc(c)}">${esc(c)}</span>`).join("")}</div>
      <div class="row"><input id="chatIn" placeholder="Type a message…" style="flex:1"><button class="btn pri" id="chatSend">Send</button></div></div>
    <div class="card"><h2>What the chat starts</h2><ol class="small" style="padding-left:18px;margin:0 0 12px">
      <li>The assistant asks for the cookie, quantity, delivery or pickup, pincode, name and mobile.</li><li>It calls <b>capture_order</b>; the server checks every field.</li><li>The order appears in Orders with a UPI link; price comes from the catalog.</li><li>CRM gets the customer as a lead; ERP gets a draft sales order.</li><li>Refund requests wait in Refunds for a person.</li></ol>
      ${last ? `<div class="note ok">${esc(last.text)}</div><button class="btn" id="openLast" style="margin-top:10px">Open the order</button>` : '<div class="empty">No order captured in this conversation yet.</div>'}
      <h3 style="margin:16px 0 6px">Chat totals</h3><div class="small">Captured orders: <b>${ST.metrics.captured_orders}</b> · paid: <b>${ST.metrics.paid_orders}</b> · refunds waiting: <b>${ST.metrics.pending_refunds}</b></div></div></div>`;
  },
  wire() {
    const send = async (text) => { if (!text.trim()) return; const j = await api("chat", { session, text }); if (j) { chatMsgs = j.chat.msgs; render(); $("#msgs").scrollTop = 1e6; $("#chatIn").focus(); } };
    $("#chatSend").onclick = () => send($("#chatIn").value); $("#chatIn").onkeydown = (e) => { if (e.key === "Enter") send($("#chatIn").value); };
    $$("[data-chip]").forEach((c) => c.onclick = () => { $("#chatIn").value = c.dataset.chip; $("#chatIn").focus(); });
    $("#showTools").onchange = (e) => { showTools = e.target.checked; render(); };
    $("#chatNew").onclick = async () => { await api("chat/reset", { session }); chatMsgs = []; render(); };
    if ($("#openLast")) $("#openLast").onclick = () => { const id = [...chatMsgs].reverse().find((m) => m.who === "bot" && /Order (CB|WEB)-\d+/.test(m.text)).text.match(/(CB|WEB)-\d+/)[0]; go("orders"); setTimeout(() => orderDrawer(id), 100); };
    $("#msgs").scrollTop = 1e6;
  },
};

// ---------------- Orders ----------------
VIEWS.orders = {
  html() {
    const q = ($("#oSearch")?.value ?? "").toLowerCase();
    const f = { all: () => true, pending: (o) => o.status === "pending_payment", paid: (o) => o.status === "paid" && o.pay.status === "paid", refunded: (o) => o.pay.status.includes("refund") }[orderFilter];
    const rows = ST.orders.filter(f).filter((o) => !q || (o.order_id + o.name + o.phone + o.items.map((i) => i.name).join()).toLowerCase().includes(q));
    return `<div class="card"><div class="row"><div class="tabs">${[["all", "All"], ["pending", "Awaiting payment"], ["paid", "Paid"], ["refunded", "Refunded"]].map(([k, l]) => `<button class="btn ${orderFilter === k ? "on" : ""}" id="of-${k}">${l}</button>`).join("")}</div><span class="sp"></span><input id="oSearch" placeholder="Search order, name, phone, cookie" style="width:300px"></div></div>
    <div class="card"><table><tr><th>Order</th><th>From</th><th>Customer</th><th>Cookies</th><th>Fulfilment</th><th class="right">Total</th><th>Payment</th></tr>
    ${rows.map((o) => `<tr class="click" id="row-${o.order_id}" data-order="${o.order_id}"><td class="mono">${o.order_id}</td><td>${{ chatbot: "💬 chat", web: "🌐 website", app: "📱 app" }[o.source] ?? "🛍️ shop"}</td><td>${esc(o.name)}</td><td>${o.items.map((i) => `${i.qty} × ${esc(i.name)}`).join("<br>")}</td><td>${o.fulfilment === "pickup" ? "Pickup" : "Delivery " + esc(o.pincode)}</td><td class="right">${rs(o.total)}</td><td>${statusBadge(o.pay.status)}</td></tr>`).join("") || '<tr><td colspan="7"><div class="empty">No orders here.</div></td></tr>'}</table>
    <p class="small muted">Click an order to see its UPI QR code, mark it paid by hand, or request a refund.</p></div>`;
  },
  wire() {
    $$("[id^=of-]").forEach((b) => b.onclick = () => { orderFilter = b.id.slice(3); keepForm(() => render()); });
    $("#oSearch").oninput = () => keepForm(() => render()); $$("[data-order]").forEach((r) => r.onclick = () => orderDrawer(r.dataset.order));
  },
};

// ---------------- Payments ----------------
// payment screenshots customers uploaded in the shop app: the UTR the OCR read is a claim until finance confirms it
function claimsCard(list) {
  const open = list.filter((c) => c.state === "to_verify");
  return `<div class="card"><h2>Payment screenshots to check <span class="sp"></span><span class="badge ${open.length ? "warn" : ""}">${open.length}</span></h2>
    ${list.length ? list.slice(0, 12).map((c) => { const o = ST.orders.find((x) => x.order_id === c.order_id); return `<div class="claim"><a href="/api/claims/image?id=${esc(c.id)}" target="_blank" rel="noopener"><img src="/api/claims/image?id=${esc(c.id)}" alt="Screenshot ${esc(c.id)}" loading="lazy"></a>
      <div class="small"><div><b>${esc(c.id)}</b> · <a href="#" data-order-link="${esc(c.order_id)}">${esc(c.order_id)}</a> · ${o ? esc(o.name) : ""}</div>
        <div>UTR <b class="mono">${esc(c.utr ?? "—")}</b> · ${c.amount != null ? rs(c.amount) : "no amount"} of ${o ? rs(o.total) : "?"} · screen says <b>${esc(c.screen_status)}</b></div>
        ${c.problems.length ? `<div class="note warn" style="margin-top:6px">${c.problems.map(esc).join("<br>")}</div>` : '<div class="muted">UTR, amount and status match the order.</div>'}
        ${c.state === "to_verify" ? `<div class="row" style="margin-top:6px"><button class="btn sm ok" data-claim-ok="${esc(c.id)}" ${c.utr ? "" : "disabled"}>Confirm paid</button><input placeholder="Note for the customer (to reject)" id="cn-${esc(c.id)}" style="flex:1;min-width:140px"><button class="btn sm danger" data-claim-no="${esc(c.id)}">Reject</button></div>`
          : `<div>${statusBadge(c.state)} by ${esc(c.decided_by ?? "")}${c.note ? ` — ${esc(c.note)}` : ""}</div>`}</div></div>`; }).join("") : '<div class="empty">No screenshots yet. Customers upload them on their order page in the shop app.</div>'}
    <p class="small muted">The screenshot is the customer's word. Confirm when the UTR is real (bank app or statement). A Paytm confirmation or a matching bank-statement line settles it by itself.</p></div>`;
}
function wireClaims() {
  $$("[data-claim-ok]").forEach((b) => b.onclick = () => api("claims/decide", { id: b.dataset.claimOk, decision: "confirmed" }, "Payment confirmed"));
  $$("[data-claim-no]").forEach((b) => b.onclick = () => api("claims/decide", { id: b.dataset.claimNo, decision: "rejected", note: $(`#cn-${b.dataset.claimNo}`).value }, "Screenshot rejected"));
  $$("[data-order-link]").forEach((a) => a.onclick = (e) => { e.preventDefault(); orderDrawer(a.dataset.orderLink); });
}
// one order's timeline across every workflow (payment, screenshot, delivery, tickets, refunds, messages)
function timelineCard(o) {
  const h = ST.hub?.[o.order_id]; if (!h) return "";
  const links = Object.entries(h.linked).map(([k, v]) => `<span class="badge">${esc(k.replace(/_/g, " "))}: ${v.map(esc).join(", ")}</span>`).join(" ");
  return `<div class="card"><h2>Timeline</h2><div class="small" style="margin-bottom:8px">${links || ""}</div>
    ${h.timeline.slice().reverse().map((e) => `<div class="small" style="border-left:3px solid var(--line);padding:2px 0 2px 10px;margin-bottom:6px"><span class="muted">${new Date(e.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}${e.by ? ` · ${esc(e.by)}` : ""}</span><br>${esc(e.text)}</div>`).join("")}
    <div class="small muted">${h.messages} update(s) sent to the customer${ST.channels?.telegram?.on ? " (in-app, Telegram, email)" : " (in-app, email)"}.</div></div>`;
}
VIEWS.payments = {
  html() {
    const pend = ST.orders.filter((o) => o.pay.status === "created");
    return `${claimsCard(ST.claims ?? [])}${ST.paytm?.on ? `<div class="note ok">Paytm Dynamic QR is on (MID ${esc(ST.paytm.mid)}). Paid orders confirm by themselves.</div>` : '<div class="note warn">Paytm Dynamic QR is not set up: the shop shows the plain UPI QR. Payments confirm from screenshots (checked here) or the bank statement. Setting PAYTM_MID and PAYTM_MERCHANT_KEY turns on automatic confirmation.</div>'}<div class="grid g2"><div class="card"><h2>Waiting for payment <span class="sp"></span><span class="badge warn">${pend.length}</span></h2><table><tr><th>Order</th><th>Reference</th><th class="right">Amount</th><th>Link valid till</th></tr>
      ${pend.map((o) => `<tr class="click" data-order="${o.order_id}"><td class="mono">${o.order_id}</td><td class="mono">${o.pay.ref}</td><td class="right">${rs(o.total)}</td><td class="small">${new Date(o.pay.expires_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td></tr>`).join("") || '<tr><td colspan="4"><div class="empty">Nothing to collect.</div></td></tr>'}</table></div>
    <div class="card"><h2>Match the bank statement</h2><p class="small muted">Download the day's statement from the bank as CSV (HDFC, SBI, ICICI, Axis and others work). Paste it or choose the file, then press Match.</p>
      <div class="row"><input type="file" id="csvFile" accept=".csv,text/csv"><button class="btn" id="csvSample">Fill a sample statement</button></div>
      <textarea id="csvIn" rows="6" style="width:100%;margin-top:10px;font:12px ui-monospace,Menlo,monospace" placeholder="Date,Narration,Ref No,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn pri" id="csvMatch">Match payments</button></div></div></div>
    ${lastRec ? `<div class="card" id="recResult"><h2>Result: ${lastRec.rows} bank lines</h2><div class="grid g3">
      <div><h3 style="margin-bottom:8px">✅ Paid (${lastRec.paid.length})</h3>${lastRec.paid.map((p) => `<div class="bidrow win"><span>${p.order_id} · ${p.ref}</span><span>${rs(p.amount)}</span></div>`).join("") || '<div class="muted small">none</div>'}</div>
      <div><h3 style="margin-bottom:8px">🔎 To confirm (${lastRec.probable.length})</h3>${lastRec.probable.map((p, i) => `<div class="card" style="padding:10px 12px;margin-bottom:8px"><div class="small">${esc(p.narration)}</div><div class="small muted">${esc(p.why)}</div><div class="row" style="margin-top:6px"><b>${rs(p.amount)}</b> → <span class="mono">${p.order_id}</span><span class="sp"></span><button class="btn sm ok" id="conf-${i}">Confirm paid</button></div></div>`).join("") || '<div class="muted small">none</div>'}</div>
      <div><h3 style="margin-bottom:8px">⚠️ Not matched (${lastRec.unmatched.length})</h3>${lastRec.unmatched.map((u) => `<div class="bidrow no"><span class="small">${esc(u.narration)}<br>${esc(u.why)}</span><span>${rs(u.amount)}</span></div>`).join("") || '<div class="muted small">none</div>'}</div></div></div>` : ""}
    <div class="card"><h2>Going live with payments</h2><table>${ST.readiness.map((r) => `<tr><td>${r.status === "done" ? "✅" : "⏳"}</td><td>${esc(r.label)}</td><td>${r.owner_input ? '<span class="badge warn">owner input</span>' : ""}</td></tr>`).join("")}</table></div>`;
  },
  wire() {
    wireClaims();
    $$("[data-order]").forEach((r) => r.onclick = () => orderDrawer(r.dataset.order));
    $("#csvFile").onchange = async (e) => { const f = e.target.files[0]; if (f) $("#csvIn").value = await f.text(); };
    $("#csvSample").onclick = () => {
      const p = ST.orders.filter((o) => o.pay.status === "created"); const d = new Date().toLocaleDateString("en-GB").replace(/\/(\d{2})(\d{2})$/, "/$2");
      const lines = ["Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance"];
      if (p[0]) lines.push(`${d},UPI-${p[0].name.split(" ")[0].toUpperCase()}-${p[0].pay.ref.replace(/-/g, "")}-6123${String(Date.now()).slice(-8)},6123${String(Date.now()).slice(-8)},${d},,${p[0].total.toFixed(2)},25000.00`);
      if (p[1]) lines.push(`${d},UPI-${p[1].name.split(" ")[0].toUpperCase()}-COOKIES-6987${String(Date.now() + 7).slice(-8)},6987${String(Date.now() + 7).slice(-8)},${d},,${p[1].total.toFixed(2)},26000.00`);
      lines.push(`${d},NEFT-RENT-NOVEMBER,N12345,${d},15000.00,,11000.00`, `${d},UPI-UNKNOWN-SENDER-6555${String(Date.now()).slice(-8)},6555${String(Date.now()).slice(-8)},${d},,123.00,11123.00`);
      $("#csvIn").value = lines.join("\n");
    };
    $("#csvMatch").onclick = async () => { const j = await api("payments/statement", { csv: $("#csvIn").value }, "Statement matched"); if (j) { lastRec = j.result; render(); } };
    (lastRec?.probable ?? []).forEach((p, i) => { const b = $("#conf-" + i); if (b) b.onclick = async () => { if (await api("payments/manual", { payment_id: p.payment_id, utr: p.utr }, `${p.order_id} confirmed paid`)) { lastRec.probable.splice(i, 1); lastRec.paid.push(p); render(); } }; });
  },
};

// ---------------- Refunds ----------------
VIEWS.refunds = {
  html() {
    return `<div class="note">Every refund waits for a person. Approve or reject it here. After approving, send the money from the company's bank app, then record its 12-digit UTR.</div>
    <div class="card"><table><tr><th>Refund</th><th>Order</th><th>Reason</th><th class="right">Amount</th><th>Status</th><th>Action</th></tr>
    ${ST.refunds.slice().reverse().map((r) => `<tr id="rf-${r.id}"><td class="mono">${r.id}</td><td class="mono">${r.order_id}</td><td>${esc(r.reason)}</td><td class="right">${rs(r.amount_paise / 100)}</td><td>${statusBadge(r.status)}</td><td>
      ${r.status === "pending_approval" ? `<div class="row"><input id="rn-${r.id}" placeholder="Note (needed to reject)" style="width:170px"><button class="btn sm ok" id="ra-${r.id}">Approve</button><button class="btn sm danger" id="rr-${r.id}">Reject</button></div>`
      : r.status === "approved" ? `<div class="row"><input id="ru-${r.id}" placeholder="UTR of refund sent" style="width:170px"><button class="btn sm pri" id="rs-${r.id}">Record refund sent</button></div>` : `<span class="small muted">${esc(r.decided_by ?? r.by ?? "")}</span>`}</td></tr>`).join("") || '<tr><td colspan="6"><div class="empty">No refund requests. They come from the chat or from an order.</div></td></tr>'}</table></div>`;
  },
  wire() {
    ST.refunds.forEach((r) => {
      const a = $("#ra-" + r.id), j = $("#rr-" + r.id), s = $("#rs-" + r.id);
      if (a) a.onclick = () => api("refunds/decide", { id: r.id, decision: "approved", note: $("#rn-" + r.id).value }, `${r.id} approved — now send the money`);
      if (j) j.onclick = () => api("refunds/decide", { id: r.id, decision: "rejected", note: $("#rn-" + r.id).value }, `${r.id} rejected`);
      if (s) s.onclick = () => api("refunds/paid", { id: r.id, utr: $("#ru-" + r.id).value.trim() }, `${r.id} recorded as refunded`);
    });
  },
};

// ---------------- Trends ----------------
VIEWS.trends = {
  html() {
    return `<div class="note info">Trend signals from 2025–2026 industry reports, matched to our cookies. A trend shows on the shop front only after you approve it.</div>
    <div class="card"><table><tr><th>#</th><th>Trend</th><th>Region</th><th>Our cookie</th><th>Source</th><th>In the shop</th></tr>
    ${ST.trends.map((t) => `<tr><td>${t.rank}</td><td>${esc(t.name)}</td><td>${esc(t.region)}</td><td>${esc(t.matches_sku.map((id) => ST.skus.find((s) => s.id === id)?.name).join(", ") || "—")}</td><td><a href="${esc(t.source)}" target="_blank" rel="noopener" class="small">report ↗</a></td>
      <td>${t.approved ? `<button class="btn sm" id="tr-${t.id}" data-tr="${t.id}" data-v="0">✓ Shown · Hide</button>` : `<button class="btn sm ok" id="tr-${t.id}" data-tr="${t.id}" data-v="1">Approve for shop</button>`}</td></tr>`).join("")}</table></div>`;
  },
  wire() { $$("[data-tr]").forEach((b) => b.onclick = () => api("trends", { id: b.dataset.tr, approved: b.dataset.v === "1" }, b.dataset.v === "1" ? "Trend approved — it now shows in the shop" : "Trend hidden")); },
};

// ---------------- Production ----------------
VIEWS.production = {
  html() {
    return `<div class="grid g2"><div class="card"><h2>Log a production day</h2><div class="form">
      <label>Date<input type="date" id="pDate" value="${ST.today}"></label><label>Packets made<input id="pActual" type="number" placeholder="e.g. 600"></label>
      <label>Packets dispatched<input id="pDisp" type="number" placeholder="e.g. 580"></label><label>Defective packets<input id="pDef" type="number" placeholder="e.g. 4"></label>
      <button class="btn pri" id="pSave">Save day</button></div><p class="small muted">Target: ${ST.production.target} packets a day — ${ST.production.perSku} of each of the six cookies.</p></div>
    <div class="card"><h2>Recent days</h2><table><tr><th>Date</th><th>Made</th><th>Dispatched</th><th>Defects</th><th>vs target</th><th></th></tr>
      ${ST.production.records.map((r) => `<tr><td>${r.date}</td><td>${r.actualPackets}</td><td>${r.dispatchedPackets}</td><td>${r.defectPackets}</td><td>${r.variance > 0 ? "+" : ""}${r.variance}</td><td>${r.fulfilled ? '<span class="badge ok">target met</span>' : '<span class="badge warn">short</span>'}</td></tr>`).join("")}</table></div></div>
    <div class="card"><h2>Catalog and recipes</h2><table><tr><th>SKU</th><th>Cookie</th><th>Pack</th><th class="right">MRP</th><th>Shelf life</th><th>Daily target</th><th>Contains</th><th></th></tr>
      ${ST.skus.map((s) => `<tr><td class="mono">${s.id}</td><td>${COOKIE[s.id]} ${esc(s.name)}</td><td>${esc(s.pack)}</td><td class="right">${rs(s.price)}</td><td>${s.shelf} days</td><td>${ST.production.perSku}</td><td class="small">${esc(s.contains.join(", "))}</td><td><button class="btn sm" data-recipe="${s.id}">Recipe</button></td></tr>`).join("")}</table></div>`;
  },
  wire() {
    $("#pSave").onclick = () => api("production", { date: $("#pDate").value, actual: $("#pActual").value, dispatched: $("#pDisp").value, defects: $("#pDef").value }, "Production saved");
    $$("[data-recipe]").forEach((b) => b.onclick = () => { const s = ST.skus.find((x) => x.id === b.dataset.recipe); openDrawer(s.name, `<div class="note info">Master recipe per 10 kg dough batch (owner data)</div><ul>${s.recipe.split(";").map((x) => `<li>${esc(x.trim())}</li>`).join("")}</ul><div class="small muted">${s.eggless ? "100% eggless. " : ""}Contains ${esc(s.contains.join(", "))}.</div>`); });
  },
};

// ---------------- Vendors ----------------
VIEWS.vendors = {
  html() {
    return `<div class="card"><h2>Add a vendor</h2><div class="form"><label>Vendor name<input id="vName" placeholder="Company name"></label><label>Materials supplied<input id="vMat" placeholder="e.g. Ragi flour"></label>
      <label>Phone<input id="vPhone" placeholder="Mobile"></label><label class="row"><input type="checkbox" id="vQual"> Qualified to bid</label><button class="btn pri" id="vAdd">Add vendor</button></div></div>
    <div class="card"><table><tr><th>ID</th><th>Vendor</th><th>Supplies</th><th>Phone</th><th>Lab reports</th><th>Can bid</th></tr>
    ${ST.vendors.map((v) => `<tr><td class="mono">${v.id}</td><td>${esc(v.name)}</td><td>${esc(v.materials)}</td><td class="mono">${esc(v.phone)}</td><td>${ST.reports.filter((r) => r.vendorId === v.id).length}</td>
      <td>${v.qualified ? `<button class="btn sm" id="vq-${v.id}" data-vq="${v.id}" data-v="0">✓ Qualified · Remove</button>` : `<button class="btn sm ok" id="vq-${v.id}" data-vq="${v.id}" data-v="1">Qualify</button>`}</td></tr>`).join("")}</table>
    <p class="small muted">Only qualified vendors are invited to auctions. Vendor bank details and legal names are owner inputs.</p></div>`;
  },
  wire() {
    $("#vAdd").onclick = () => api("vendors", { name: $("#vName").value, materials: $("#vMat").value, phone: $("#vPhone").value, qualified: $("#vQual").checked }, "Vendor added");
    $$("[data-vq]").forEach((b) => b.onclick = () => api("vendors/qualify", { id: b.dataset.vq, qualified: b.dataset.v === "1" }, b.dataset.v === "1" ? "Vendor qualified" : "Vendor can no longer bid"));
  },
};

// ---------------- Auctions ----------------
const mmss = (ms) => { if (ms <= 0) return "0:00"; const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
VIEWS.auctions = {
  html() {
    return `<div class="card"><h2>Start a live auction</h2><div class="form"><label>What to buy<input id="aItem" placeholder="e.g. Sprouted ragi flour"></label><label>Quantity (kg)<input id="aQty" type="number" placeholder="500"></label>
      <label>Runs for (minutes)<input id="aMin" type="number" value="10"></label><button class="btn pri" id="aOpen">Open auction</button></div>
      <p class="small muted">Vendors bid the price down. Each bid must beat the best price by ₹0.50 or more. A bid in the last 2 minutes extends the close by 2 minutes. All ${ST.vendors.filter((v) => v.qualified).length} qualified vendors are invited.</p></div>
    ${ST.auctions.map((a) => `<div class="auc" id="auc-${a.id}"><div class="row"><h2>${a.id} · ${esc(a.item)}</h2>${statusBadge(a.state)}<span class="sp"></span>${a.state === "open" ? `<span class="clock" data-close="${a.closesAt}">${mmss(a.closesAt - Date.now())}</span>` : ""}</div>
      <div class="grid g3" style="margin-top:12px"><div><div class="muted small">Best price</div><div class="big">${a.best ? rs(a.best.priceInr) : "—"}<span class="muted" style="font-size:16px">/kg</span></div><div class="small">${a.best ? esc(a.best.vendor) : "no bids yet"}</div>
        ${a.state === "closed" ? `<div class="note ${a.result.winner ? "ok" : ""}" style="margin-top:10px">${a.result.winner ? `🏆 Winner: <b>${esc(a.result.winner)}</b> at ${rs(a.result.priceInr)}/kg` : esc(a.result.reason)}</div>` : ""}</div>
        <div>${a.state === "open" ? `<div class="muted small">Place a bid (as the vendor)</div><div class="form" style="grid-template-columns:1fr"><select id="bv-${a.id}">${a.qualified.map((v) => `<option>${esc(v)}</option>`).join("")}<option>Unknown Traders</option></select><input id="bp-${a.id}" type="number" step="0.1" placeholder="Price per kg (₹)"><button class="btn pri" id="bb-${a.id}">Place bid</button></div>
          <div class="row" style="margin-top:8px"><button class="btn sm" id="ae-${a.id}">End now</button><button class="btn sm danger" id="ac-${a.id}">Cancel auction</button></div>` : ""}</div>
        <div><div class="muted small">Bids</div>${a.bids.map((b, i) => `<div class="bidrow ${i === 0 && a.state === "closed" ? "win" : ""}"><span>${esc(b.vendor)}</span><b>${rs(b.priceInr)}</b></div>`).join("") || '<div class="small muted">—</div>'}
          ${a.refused.map((r) => `<div class="bidrow no"><span class="small">${esc(r.vendor)} ${rs(r.price)}<br>${esc(r.why)}</span></div>`).join("")}</div></div></div>`).join("") || '<div class="empty">No auctions yet. Start one above.</div>'}`;
  },
  wire() {
    $("#aOpen").onclick = () => api("auctions", { item: $("#aItem").value, qtyKg: $("#aQty").value, minutes: $("#aMin").value }, "Auction is live");
    ST.auctions.forEach((a) => {
      if ($("#bb-" + a.id)) $("#bb-" + a.id).onclick = () => api("auctions/bid", { id: a.id, vendor: $("#bv-" + a.id).value, price: $("#bp-" + a.id).value }, "Bid accepted");
      if ($("#ae-" + a.id)) $("#ae-" + a.id).onclick = () => api("auctions/end", { id: a.id }, "Auction closed");
      if ($("#ac-" + a.id)) $("#ac-" + a.id).onclick = () => { if (confirm("Cancel this auction? Bids are kept but nobody wins.")) api("auctions/cancel", { id: a.id }, "Auction cancelled"); };
    });
  },
};
setInterval(() => { if (page() !== "auctions") return; let ended = false; $$(".clock[data-close]").forEach((c) => { const ms = +c.dataset.close - Date.now(); c.textContent = mmss(ms); c.classList.toggle("hot", ms < 120000); if (ms <= 0) ended = true; }); if (ended) keepForm(() => load()); }, 500);

// ---------------- Lab reports ----------------
VIEWS.reports = {
  html() {
    return `<div class="card"><h2>Upload a test report</h2><div class="form">
      <label>Vendor<select id="rV">${ST.vendors.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join("")}</select></label><label>Raw material<input id="rMat" placeholder="e.g. Sprouted ragi flour"></label>
      <label>Batch number<input id="rBatch" placeholder="e.g. RG-1123"></label><label>Lab name<input id="rLab" placeholder="NABL-accredited lab"></label><label>Report date<input type="date" id="rDate"></label>
      <label class="full">Results (one per line, “test: value”)<textarea id="rRes" rows="3" placeholder="moisture: 9.8%&#10;aflatoxin: <5 ppb"></textarea></label>
      <label class="full">Report file (PDF, JPG or PNG, up to ${ST.reportRules.maxMb} MB)<input type="file" id="rFile" accept=".pdf,.jpg,.jpeg,.png"></label><button class="btn pri" id="rUp">Upload report</button></div>
      <p class="small muted">The file's fingerprint (SHA-256) is checked so the same report cannot be uploaded twice. Reports older than ${ST.reportRules.validDays} days must be renewed.</p></div>
    <div class="card"><table><tr><th>Report</th><th>Vendor</th><th>Material · batch</th><th>Lab · date</th><th>Results</th><th>Status</th><th>Review</th></tr>
    ${ST.reports.map((r) => `<tr><td class="mono">${r.id}</td><td>${esc(ST.vendors.find((v) => v.id === r.vendorId)?.name)}</td><td>${esc(r.rawMaterial)} · ${esc(r.batchNo)}</td><td>${esc(r.labName)} · ${esc(r.reportDate)}</td><td class="small">${Object.entries(r.results).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join("<br>")}</td><td>${statusBadge(r.status)}</td>
      <td>${r.status === "pending_review" ? `<div class="row"><input id="rn-${r.id}" placeholder="Note (needed to reject)" style="width:160px"><button class="btn sm ok" id="ra-${r.id}">Accept</button><button class="btn sm danger" id="rr-${r.id}">Reject</button></div>` : `<span class="small muted">${esc(r.reviewNote ?? "")}</span>`}</td></tr>`).join("")}</table></div>`;
  },
  wire() {
    $("#rUp").onclick = async () => {
      const f = $("#rFile").files[0]; if (!f) return toast("Choose the report file first", "err");
      const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const results = Object.fromEntries($("#rRes").value.split("\n").map((l) => l.split(":")).filter((p) => p.length > 1 && p[0].trim()).map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
      api("reports", { vendorId: $("#rV").value, rawMaterial: $("#rMat").value, batchNo: $("#rBatch").value, labName: $("#rLab").value, reportDate: $("#rDate").value, fileName: f.name, sizeBytes: f.size, sha256: sha, results }, "Report uploaded — waiting for review");
    };
    ST.reports.forEach((r) => { if ($("#ra-" + r.id)) { $("#ra-" + r.id).onclick = () => api("reports/review", { id: r.id, decision: "accepted", note: $("#rn-" + r.id).value }, "Report accepted"); $("#rr-" + r.id).onclick = () => api("reports/review", { id: r.id, decision: "rejected", note: $("#rn-" + r.id).value }, "Report rejected"); } });
  },
};

// ---------------- Pickups ----------------
VIEWS.pickups = {
  html() {
    const fleet = ST.pickups.filter((p) => p.mode === "company_fleet"), vt = ST.pickups.filter((p) => p.mode === "vendor_transport");
    return `<div class="card"><h2>Book a pickup</h2><div class="form">
      <label>Vendor<select id="puV">${ST.vendors.map((v) => `<option>${esc(v.name)}</option>`).join("")}</select></label><label>Purchase order<input id="puPO" placeholder="PO-0009"></label><label>Weight (kg)<input id="puKg" type="number" placeholder="200"></label>
      <label>Pickup area<select id="puPin">${Object.entries(ST.pins).map(([p, x]) => `<option value="${p}">${x[0]} (${p})</option>`).join("")}</select></label>
      <label>Date<input type="date" id="puDate" value="${ST.today}"></label><label>From<input type="time" id="puS" value="09:00"></label><label>To<input type="time" id="puE" value="11:00"></label>
      <label>How it comes<select id="puMode"><option value="company_fleet">Our EV collects it</option><option value="vendor_transport">Vendor brings it</option></select></label><label>Vehicle note (vendor transport)<input id="puNote" placeholder="e.g. Tempo AP 31 XX"></label>
      <button class="btn pri" id="puBook">Book pickup</button></div></div>
    <div class="card"><h2>🚐 Collected by our EVs</h2><table><tr><th>Pickup</th><th>Vendor · PO</th><th>Kg</th><th>Window</th><th>Status</th><th>Action</th></tr>
      ${fleet.map((p) => `<tr><td class="mono">${p.id}</td><td>${esc(p.vendor)} · ${esc(p.purchaseOrder)}</td><td>${p.kg}</td><td>${p.window.date} ${p.window.start}–${p.window.end}</td><td>${statusBadge(p.status)}${p.vehicle ? ` <span class="badge">${p.vehicle}</span>` : ""}</td>
        <td>${p.status === "scheduled" || p.status === "assigned" ? `<div class="row"><select id="pv-${p.id}">${ST.fleet.map((v) => `<option ${v.id === p.vehicle ? "selected" : ""}>${v.id}</option>`).join("")}</select><button class="btn sm" id="pa-${p.id}">Assign van</button>${p.status === "assigned" ? `<button class="btn sm ok" id="pc-${p.id}">Collected</button>` : ""}<button class="btn sm danger" id="px-${p.id}">Cancel</button></div>` : ""}</td></tr>`).join("") || '<tr><td colspan="6"><div class="empty">None booked.</div></td></tr>'}</table>
      <p class="small muted">Company-EV pickups become stops on that day's route in Fleet &amp; routes.</p></div>
    <div class="card"><h2>🚚 Brought by the vendor</h2><table><tr><th>Pickup</th><th>Vendor · PO</th><th>Kg</th><th>Progress</th><th>Update</th></tr>
      ${vt.map((p) => { const t = p.transport, order = ["scheduled", "dispatched", "in_transit", "delivered"], i = order.indexOf(t?.status); return `<tr><td class="mono">${p.id}</td><td>${esc(p.vendor)} · ${esc(p.purchaseOrder)}<div class="small muted">${esc(t?.vehicleNote ?? "")}</div></td><td>${p.kg}</td>
        <td><div class="steps">${t?.status === "cancelled" ? '<span class="cur">cancelled</span>' : order.map((s, k) => `<span class="${k < i ? "done" : k === i ? "cur" : ""}">${s.replace("_", " ")}</span>`).join("")}</div></td>
        <td><div class="row">${(t?.next ?? []).map((s) => `<button class="btn sm ${s === "cancelled" ? "danger" : ""}" id="tv-${p.id}-${s}" data-tv="${p.id}" data-s="${s}">${s === "cancelled" ? "Cancel" : "Mark " + s.replace("_", " ")}</button>`).join("")}</div></td></tr>`; }).join("") || '<tr><td colspan="5"><div class="empty">None booked.</div></td></tr>'}</table></div>`;
  },
  wire() {
    $("#puBook").onclick = () => api("pickups", { vendor: $("#puV").value, po: $("#puPO").value, kg: $("#puKg").value, pincode: $("#puPin").value, date: $("#puDate").value, start: $("#puS").value, end: $("#puE").value, mode: $("#puMode").value, vehicleNote: $("#puNote").value }, "Pickup booked");
    ST.pickups.forEach((p) => {
      if ($("#pa-" + p.id)) $("#pa-" + p.id).onclick = () => api("pickups/assign", { id: p.id, vehicle: $("#pv-" + p.id).value }, `${p.id} assigned`);
      if ($("#pc-" + p.id)) $("#pc-" + p.id).onclick = () => api("pickups/collect", { id: p.id }, `${p.id} collected`);
      if ($("#px-" + p.id)) $("#px-" + p.id).onclick = () => { if (confirm(`Cancel pickup ${p.id}?`)) api("pickups/cancel", { id: p.id }, `${p.id} cancelled`); };
    });
    $$("[data-tv]").forEach((b) => b.onclick = () => api("transport/advance", { id: b.dataset.tv, status: b.dataset.s }, `${b.dataset.tv}: ${b.dataset.s.replace("_", " ")}`));
  },
};

// ---------------- Fleet & routes ----------------
VIEWS.fleet = {
  html() {
    const P = ST.plan;
    return `<div class="grid g4">${ST.fleet.map((v) => `<div class="card kpi" id="van-${v.id}"><div class="l">${v.id} · <span class="small">${esc(v.registration)}</span></div><div class="v">${v.socPct}%</div><div class="s muted">battery · ${v.rangeKm} km range · ${v.payloadKg} kg payload · ${v.status}</div></div>`).join("")}
      <div class="card" style="grid-column:span 2"><h2>Plan the day's routes</h2><div class="row"><input type="date" id="flDate" value="${P?.date ?? ST.today}"><button class="btn pri" id="flPlan">Plan routes</button>${P ? '<button class="btn" id="flPlay">▶ Play tracking</button>' : ""}</div>
        <p class="small muted">Paid delivery orders and company-EV pickups for the date. Planned by VROOM on OpenStreetMap roads (OSRM), within each van's load and battery range.</p></div></div>
    ${P ? `<div class="card"><div class="row"><span class="badge ok">${esc(P.engine)}</span><span class="badge">${P.km} km in all</span>${P.minutes ? `<span class="badge">${P.minutes} min driving</span>` : ""}${P.unassigned.length ? `<span class="badge err">${P.unassigned.length} not assigned</span>` : '<span class="badge ok">every stop covered</span>'}<span class="sp"></span><span class="small muted" id="trackInfo"></span></div>
      ${P.missing.length ? `<div class="note" style="margin-top:10px">${P.missing.map(esc).join("<br>")}</div>` : ""}<div id="map" style="margin-top:12px"></div></div>
      <div class="grid g2">${P.routes.map((r, k) => `<div class="card"><h2><span style="color:${["#c2410c", "#2d6a3e"][k % 2]}">●</span> ${esc(r.van)} <span class="sp"></span><span class="badge">${r.km ?? "—"} km${r.minutes ? ` · ${r.minutes} min` : ""}</span></h2><table><tr><th>Arrive</th><th>Stop</th><th>Kg</th><th>Load after</th></tr>
        ${r.stops.map((s) => `<tr><td>${s.arrive != null ? "+" + s.arrive + " min" : ""}</td><td>${s.kind === "pickup" ? "📦 " : "🍪 "}${esc(s.label)}</td><td>${s.kind === "pickup" ? "+" : "−"}${s.kg}</td><td>${s.load ?? ""}</td></tr>`).join("")}</table></div>`).join("")}</div>` : '<div class="empty">No routes planned yet. Pick a date and press Plan routes.</div>'}
    <div class="card"><h2>Geofences and alerts (Traccar)</h2><p class="small">Alerts fire when a van enters or leaves the kitchen, a vendor pickup point or a delivery point.</p>
      <table><tr><th>Geofence</th><th>Radius</th><th>Location</th></tr>${ST.geofences.map((g) => `<tr><td>${esc(g.name)}</td><td>${g.radius_m} m</td><td>${typeof g.center.lat === "number" ? `${g.center.lat}, ${g.center.lng}` : '<span class="badge warn">owner input needed</span>'}</td></tr>`).join("")}</table></div>`;
  },
  wire() {
    $("#flPlan").onclick = () => api("fleet/plan", { date: $("#flDate").value }, "Routes planned");
    const P = ST.plan; if (!P || !window.L) return;
    map = L.map("map", { zoomControl: true }); L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap contributors", maxZoom: 18 }).addTo(map);
    const all = []; P.routes.forEach((r, k) => { const c = ["#c2410c", "#2d6a3e"][k % 2]; L.polyline(r.path, { color: c, weight: 5, opacity: .85 }).addTo(map); all.push(...r.path);
      r.stops.forEach((s) => L.circleMarker(s.at, { radius: 8, color: "#fff", weight: 2, fillColor: s.kind === "pickup" ? "#7c3aed" : c, fillOpacity: 1 }).addTo(map).bindTooltip(s.label.split(" · ").pop().replace(" (sample)", ""))); });
    L.circleMarker([ST.depot.lat, ST.depot.lng], { radius: 11, color: "#fff", weight: 3, fillColor: "#6a3d25", fillOpacity: 1 }).addTo(map).bindTooltip("Kitchen (Example Estate)", { permanent: true, direction: "top", offset: [0, -10] });
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [24, 24] });
    if ($("#flPlay")) $("#flPlay").onclick = () => {
      clearInterval(playTimer); const path = P.routes[0].path; let i = 0; const van = L.circleMarker(path[0], { radius: 11, color: "#fff", weight: 3, fillColor: "#1d4ed8", fillOpacity: 1 }).addTo(map);
      playTimer = setInterval(() => { i = Math.min(path.length - 1, i + Math.max(1, Math.floor(path.length / 300))); van.setLatLng(path[i]); const kmh = Math.round(24 + 10 * Math.sin(i / 25)), soc = Math.round(ST.fleet[0].socPct - 25 * (i / path.length));
        const ti = $("#trackInfo"); if (!ti) { clearInterval(playTimer); return; } ti.textContent = `${P.routes[0].van} (simulated): ${(kmh / 1.852).toFixed(1)} knots from Traccar → ${kmh} km/h · battery ${soc}%`; if (i >= path.length - 1) clearInterval(playTimer); }, 60);
    };
  },
};

// ---------------- CRM ----------------
VIEWS.crm = {
  html() {
    const C = ST.crm, d = C.dash;
    return `<div class="grid g4"><div class="card kpi"><div class="l">Leads</div><div class="v">${d.counts.lead}</div><div class="s muted">${d.chatbotLeads} from the chat</div></div><div class="card kpi"><div class="l">Retailers</div><div class="v">${d.counts.retailer}</div></div>
      <div class="card kpi"><div class="l">Distributors</div><div class="v">${d.counts.distributor}</div></div><div class="card kpi"><div class="l">Win rate</div><div class="v">${d.winRate == null ? "—" : Math.round(d.winRate * 100) + "%"}</div><div class="s muted">${d.followUpsDue.length} follow-ups due</div></div></div>
    <div class="card"><h2>Sales pipeline</h2><div class="pipe">${C.stages.map((s) => `<div class="pcol"><h3>${s}<span>${d.pipeline[s]}</span></h3>${C.records.filter((r) => r.pipeline_stage === s).map((r) => `<div class="pcard"><b>${esc(r.name)}</b><div class="muted">${r.kind}${r.next_follow_up ? ` · follow up ${r.next_follow_up}` : ""}</div></div>`).join("")}</div>`).join("")}</div></div>
    <div class="grid g32"><div class="card"><h2>Records</h2><table><tr><th>Name</th><th>Type</th><th>Stage</th><th>Next follow-up</th><th></th></tr>
      ${C.records.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${r.kind}</td><td><select id="cs-${i}">${C.stages.map((s) => `<option ${s === r.pipeline_stage ? "selected" : ""}>${s}</option>`).join("")}</select></td><td><input type="date" id="cf-${i}" value="${r.next_follow_up ?? ""}"></td><td><button class="btn sm" id="cu-${i}">Save</button></td></tr>`).join("")}</table></div>
      <div class="card"><h2>Add to the CRM</h2><div class="form" style="grid-template-columns:1fr 1fr"><label>Type<select id="cK"><option value="lead">Lead</option><option value="retailer">Retailer</option><option value="distributor">Distributor</option></select></label><label>Name<input id="cN" placeholder="Business name"></label>
        <label>Stage<select id="cS">${C.stages.map((s) => `<option>${s}</option>`).join("")}</select></label><label>Next follow-up<input type="date" id="cF"></label><label>Source<select id="cSrc"><option>Website</option><option>Referral</option><option>Farmers Market</option><option>Retail Partner</option><option>Distributor</option><option>Other</option></select></label>
        <button class="btn pri" id="cAdd">Add</button></div>
        <h3 style="margin:16px 0 8px">Follow-ups due</h3>${d.followUpsDue.map((f) => `<div class="bidrow"><span>${esc(f.name)}</span><span class="small">${f.due}</span></div>`).join("") || '<div class="small muted">None due today.</div>'}</div></div>`;
  },
  wire() {
    $("#cAdd").onclick = () => api("crm", { kind: $("#cK").value, name: $("#cN").value, stage: $("#cS").value, follow: $("#cF").value, source: $("#cSrc").value }, "Added to the CRM");
    ST.crm.records.forEach((r, i) => { $("#cu-" + i).onclick = () => api("crm/update", { name: r.name, stage: $("#cs-" + i).value, follow: $("#cf-" + i).value }, `${r.name} updated`); });
  },
};

// ---------------- Settings ----------------
VIEWS.settings = {
  html() {
    return `<div class="grid g2"><div class="card"><h2>Company UPI ID</h2><p class="small">Payments go straight to the company's bank account. Enter the merchant UPI ID from the bank's set-up. New payment links use it at once.</p>
      <div class="row"><input id="sVpa" placeholder="name@bank" value="${ST.upi.sample ? "" : esc(ST.upi.vpa)}" style="flex:1"><button class="btn pri" id="sVpaSave">Save UPI ID</button></div>
      <p class="small" style="margin-top:8px">Now: <b class="mono">${esc(ST.upi.vpa)}</b> ${ST.upi.sample ? '<span class="badge warn">sample — not a real account</span>' : '<span class="badge ok">set</span>'}</p></div>
    <div class="card"><h2>Legal details</h2><table><tr><td>Brand</td><td><b>${esc(ST.brand)}</b></td></tr><tr><td>GSTIN</td><td><span class="badge warn">pending owner confirmation</span></td></tr><tr><td>FSSAI licence</td><td><span class="badge warn">pending owner confirmation</span></td></tr><tr><td>“Organic” jaggery claim</td><td><span class="badge warn">waits for the supplier's certificate</span></td></tr></table>
      <p class="small muted">Pending numbers are never printed on labels, invoices or the website until confirmed.</p></div></div>
    <div class="card"><h2>Going live with payments</h2><table>${ST.readiness.map((r) => `<tr><td>${r.status === "done" ? "✅" : "⏳"}</td><td>${esc(r.label)}</td><td>${r.owner_input ? '<span class="badge warn">owner input</span>' : ""}</td></tr>`).join("")}</table></div>
    <div class="card"><h2>Inputs the owners still need to give</h2><ul>${[...ST.ownerInputs.map((x) => x.replace("TODO_OWNER: ", "")), ...ST.geofencePending.map((x) => x.replace("TODO_OWNER: ", "")), "Vans: registration plates, battery sizes and payloads", "Drivers and their phones (for the Traccar Client app)", "Where alerts go: SMS, email or WhatsApp", "Which small open-source model runs the chat assistant"].map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
    <div class="card"><h2>Sample data</h2><p class="small">This console runs on this Mac only, with sample customers, vendors and places. Reset puts the sample data back.</p><button class="btn danger" id="sReset">Reset sample data</button></div>`;
  },
  wire() {
    $("#sVpaSave").onclick = () => api("settings/upi", { vpa: $("#sVpa").value }, "UPI ID saved");
    $("#sReset").onclick = () => { if (confirm("Put the sample data back? Orders, auctions and changes made today are cleared.")) { chatMsgs = []; cart = {}; lastRec = null; api("reset", {}, "Sample data restored"); } };
  },
};

load();
