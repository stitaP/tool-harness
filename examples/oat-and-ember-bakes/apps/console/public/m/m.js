// Oat & Ember Team — one installable app; each person sees the app for their team (role).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const rs = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
let ME = null, ST = null, ROLES = {}, FIRST = false, tab = null, asRole = null, authMode = "in", cart = {}, rec = null, chat = [], installEvt = null, map = null;
const chatSession = "m-" + Math.random().toString(36).slice(2, 8);
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; render(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).catch(() => {});

function toast(m, k = "") { const t = document.createElement("div"); t.className = "toast " + k; t.textContent = m; $("#toast").appendChild(t); setTimeout(() => t.remove(), k === "err" ? 4800 : 2600); }
async function req(path, body) { const r = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return r.json(); }
async function api(path, body = {}, ok) {
  const j = await req(path, body);
  if (j.auth) { ME = null; render(); return null; }
  if (j.state) ST = j.state;
  if (!j.ok) { toast(j.error, "err"); render(); return null; }
  if (ok) toast(ok, "ok"); render(); return j;
}
async function refresh() { const s = await req("state"); if (s.auth) { ME = null; return; } if (s.state) ST = s.state; }
setInterval(async () => { if (!ME || document.hidden || $("#sheet").classList.contains("open") || document.activeElement?.matches?.("input,textarea,select")) return; await refresh(); render(); }, 20000);
async function boot() { const me = await req("auth/me"); ROLES = me.roles; FIRST = me.firstRun; ME = me.user; if (ME) { const s = await req("state"); ST = s.state; } render(); }
const role = () => asRole ?? ME.role;
const sheet = (html, wire) => { $("#sheetBody").innerHTML = html; $("#sheet").classList.add("open"); wire?.(); };
const closeSheet = () => $("#sheet").classList.remove("open");
$("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
const notReady = (k) => ST.mods?.[k] ? "" : `<div class="note">This part is still being built on the Team Apps board (${ST.cards[k]}).</div>`;
const badge = (s) => ({ pending_payment: '<span class="badge warn">awaiting payment</span>', created: '<span class="badge warn">awaiting payment</span>', paid: '<span class="badge ok">paid</span>', refunded: '<span class="badge blue">refunded</span>', partially_refunded: '<span class="badge blue">part refunded</span>',
  packed: '<span class="badge">packed</span>', out_for_delivery: '<span class="badge blue">out for delivery</span>', delivered: '<span class="badge ok">delivered</span>', failed: '<span class="badge err">not delivered</span>', needs_call: '<span class="badge err">call customer</span>',
  open: '<span class="badge warn">open</span>', in_progress: '<span class="badge blue">in progress</span>', resolved: '<span class="badge ok">resolved</span>', pending_approval: '<span class="badge warn">waiting for approval</span>', approved: '<span class="badge blue">approved — send money</span>', rejected: '<span class="badge err">rejected</span>',
  pending_review: '<span class="badge warn">to review</span>', accepted: '<span class="badge ok">accepted</span>', scheduled: '<span class="badge warn">scheduled</span>', assigned: '<span class="badge blue">van assigned</span>', collected: '<span class="badge ok">collected</span>', cancelled: '<span class="badge err">cancelled</span>', closed: '<span class="badge">closed</span>', pending: '<span class="badge warn">waiting for approval</span>', active: '<span class="badge ok">active</span>', disabled: '<span class="badge err">switched off</span>' })[s] ?? `<span class="badge">${esc(s)}</span>`;

// ---------- login and registration ----------
function loginView() {
  const reg = authMode === "up" || FIRST;
  return `<div class="login"><img class="logo" src="/m/icon.svg" alt=""><div><h1>Oat &amp; Ember Team</h1><p class="muted">The app for every team at Oat &amp; Ember Bakes.</p></div>
  ${FIRST ? '<div class="note info">No accounts yet. The first account you create is the <b>owner</b> account.</div>' : `<div class="seg"><button id="segIn" class="${reg ? "" : "on"}">Sign in</button><button id="segUp" class="${reg ? "on" : ""}">Register</button></div>`}
  <div class="form">${reg ? '<label>Your name<input id="aName" autocomplete="name"></label>' : ""}
    <label>Mobile number or email<input id="aLogin" autocomplete="username" inputmode="email"></label>
    <label>Password${reg ? " (at least 8 characters)" : ""}<input id="aPass" type="password" autocomplete="${reg ? "new-password" : "current-password"}"></label>
    ${reg && !FIRST ? `<label>Your team<select id="aRole">${Object.entries(ROLES).filter(([k]) => k !== "owner").map(([k, r]) => `<option value="${k}">${r.label} — ${r.app}</option>`).join("")}</select></label>` : ""}
    <button class="btn pri wide" id="aGo">${reg ? "Create account" : "Sign in"}</button>
    ${reg && !FIRST ? '<p class="small muted">The owner approves new accounts before they can sign in.</p>' : ""}</div></div>`;
}
function wireLogin() {
  if ($("#segIn")) { $("#segIn").onclick = () => { authMode = "in"; render(); }; $("#segUp").onclick = () => { authMode = "up"; render(); }; }
  $("#aGo").onclick = async () => {
    const reg = authMode === "up" || FIRST;
    if (reg) {
      const j = await req("auth/register", { name: $("#aName").value, login: $("#aLogin").value, password: $("#aPass").value, role: $("#aRole")?.value });
      if (!j.ok) return toast(j.error, "err");
      if (j.user.status === "pending") { authMode = "in"; render(); return sheet(`<h2>Account created</h2><p>Thank you, ${esc(j.user.name)}. The owner will approve your account for the <b>${esc(ROLES[j.user.role].label)}</b>. You can sign in after that.</p><button class="btn pri wide" onclick="document.getElementById('sheet').classList.remove('open')">OK</button>`); }
      FIRST = false;
    }
    const j = await req("auth/login", { login: $("#aLogin").value, password: $("#aPass").value });
    if (!j.ok) return toast(j.error, "err");
    ME = j.user; tab = null; asRole = null; const s = await req("state"); ST = s.state; toast(`Welcome, ${ME.name}`, "ok"); render();
  };
}

// ---------- shared pieces ----------
const orderLine = (o) => `<div class="item" data-ord="${o.order_id}"><div class="top"><b class="mono">${o.order_id}</b>${badge(o.pay.status)}</div><div>${esc(o.name)} · ${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(", ")}</div><div class="row muted small"><span>${o.fulfilment === "pickup" ? "Pickup" : "Delivery " + esc(o.pincode)}</span><span class="sp"></span><b>${rs(o.total)}</b></div></div>`;
function crmDash() {
  const C = ST.crm, d = C.dash, max = Math.max(1, ...C.stages.map((s) => d.pipeline[s]));
  const src = {}; C.records.forEach((r) => { src[r.source ?? "Other"] = (src[r.source ?? "Other"] ?? 0) + 1; });
  return `<div class="kpis"><div class="kpi"><b>${d.counts.lead}</b><span>leads (${d.chatbotLeads} from chat)</span></div><div class="kpi"><b>${d.counts.retailer + d.counts.distributor}</b><span>retailers &amp; distributors</span></div>
    <div class="kpi"><b>${d.winRate == null ? "—" : Math.round(d.winRate * 100) + "%"}</b><span>win rate</span></div><div class="kpi"><b>${d.followUpsDue.length}</b><span>follow-ups due</span></div></div>
  <div class="card"><h2>Sales funnel</h2><div class="bars">${C.stages.map((s) => `<div class="b"><span>${s}</span><span class="t"><i style="width:${(100 * d.pipeline[s]) / max}%"></i></span><b>${d.pipeline[s]}</b></div>`).join("")}</div></div>
  <div class="card"><h2>Where leads come from</h2><div class="bars">${Object.entries(src).map(([k, v]) => `<div class="b"><span>${esc(k)}</span><span class="t"><i style="width:${(100 * v) / C.records.length}%"></i></span><b>${v}</b></div>`).join("")}</div></div>
  <div class="card"><h2>Follow-ups due</h2>${d.followUpsDue.map((f) => `<div class="row small"><span>${esc(f.name)}</span><span class="sp"></span><span class="muted">${f.kind} · ${f.due}</span></div>`).join("") || '<p class="muted small">None due.</p>'}</div>`;
}
function mapOf(routes, filterVan) {
  setTimeout(() => {
    if (!window.L || !$("#map")) return; if (map) { map.remove(); map = null; }
    map = L.map("map", { zoomControl: false }); L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap", maxZoom: 18 }).addTo(map);
    const all = []; routes.filter((r) => !filterVan || r.van === filterVan).forEach((r, k) => { L.polyline(r.path, { color: ["#c2410c", "#2d6a3e"][k % 2], weight: 5 }).addTo(map); all.push(...r.path); r.stops.forEach((s) => L.circleMarker(s.at, { radius: 7, color: "#fff", weight: 2, fillColor: s.kind === "pickup" ? "#7c3aed" : "#c2410c", fillOpacity: 1 }).addTo(map).bindTooltip(s.label.split(" · ").pop())); });
    L.circleMarker([ST.depot.lat, ST.depot.lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#6a3d25", fillOpacity: 1 }).addTo(map).bindTooltip("Kitchen");
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [18, 18] }); else map.setView([ST.depot.lat, ST.depot.lng], 12);
  }, 50);
  return '<div id="map"></div>';
}
const plannedCard = (filterVan) => ST.plan ? `<div class="card"><h2>Route ${filterVan ? "for " + filterVan : ""}<span class="sp"></span><span class="badge ok">${ST.plan.km} km</span></h2>${mapOf(ST.plan.routes, filterVan)}
  ${ST.plan.routes.filter((r) => !filterVan || r.van === filterVan).map((r) => `<h3 style="margin:12px 0 6px;font-size:15px">${esc(r.van)} · ${r.km} km</h3>${r.stops.map((s) => `<div class="row small" style="padding:5px 0;border-bottom:1px dashed var(--line)"><span>${s.arrive != null ? "+" + s.arrive + "m" : ""}</span><span>${s.kind === "pickup" ? "📦" : "🍪"} ${esc(s.label)}</span><span class="sp"></span><span class="muted">${s.kind === "pickup" ? "+" : "−"}${s.kg} kg</span></div>`).join("")}`).join("")}</div>` : '<div class="empty">No route planned for today yet.</div>';

// ---------- team apps ----------
const APPS = {};
APPS.sales = { tabs: [["home", "📈", "Today"], ["order", "🛍️", "New order"], ["leads", "👥", "Leads"], ["crm", "📊", "CRM"]], views: {
  home: () => { const t = ST.targets, mine = t?.rows.find((r) => r.rep === ME.name); const today = ST.orders.filter((o) => o.by === ME.name);
    return `${notReady("targets")}<div class="kpis"><div class="kpi"><b>${today.length}</b><span>orders I took</span></div><div class="kpi"><b>${rs(today.reduce((a, o) => a + o.total, 0))}</b><span>their value</span></div></div>
    ${mine ? `<div class="card"><h2>My target this month</h2><div class="prog"><i style="width:${Math.min(100, mine.pct)}%"></i></div><p class="small">${rs(mine.salesInr)} of ${rs(mine.targetInr)} — ${mine.pct}% · ${rs(mine.gapInr)} to go</p></div>` : ""}
    ${t ? `<div class="card"><h2>Target progress</h2>${t.rows.map((r) => `<div class="small" style="margin:6px 0"><div class="row"><b>${esc(r.rep)}</b><span class="sp"></span>${r.pct}%</div><div class="prog"><i style="width:${Math.min(100, r.pct)}%"></i></div></div>`).join("")}</div>
      <div class="card"><h2>Leaderboard · ${t.month}</h2>${t.board.map((r, i) => `<div class="row small" style="padding:5px 0"><b>${i + 1}.</b><span>${esc(r.rep)}</span><span class="sp"></span><b>${rs(r.salesInr)}</b></div>`).join("")}</div>` : ""}
    <div class="card"><h2>Follow-ups due today</h2>${ST.crm.dash.followUpsDue.map((f) => `<div class="row small"><span>${esc(f.name)}</span><span class="sp"></span><span class="muted">${f.kind}</span></div>`).join("") || '<p class="small muted">None.</p>'}</div>`; },
  order: () => { const sub = Object.entries(cart).reduce((a, [id, q]) => a + q * ST.skus.find((s) => s.id === id).price, 0);
    return `<div class="card"><h2>Cookies</h2>${ST.skus.map((s) => `<div class="row" style="padding:7px 0;border-bottom:1px dashed var(--line)"><div style="flex:1"><b class="small">${esc(s.name)}</b><div class="muted small">${esc(s.pack)} · ${rs(s.price)}</div></div><button class="btn sm" data-m="${s.id}">−</button><b style="width:22px;text-align:center" id="cq-${s.id}">${cart[s.id] || 0}</b><button class="btn sm" data-p="${s.id}">+</button></div>`).join("")}
      <div class="row" style="margin-top:10px"><span>Subtotal</span><span class="sp"></span><b id="oSub">${rs(sub)}</b></div><p class="small muted">Delivery is free above ${rs(ST.shipping.threshold)}; ${rs(ST.shipping.flat)} below.</p></div>
    <div class="card form"><label>Customer name<input id="oName"></label><label>Mobile<input id="oPhone" inputmode="tel"></label><label>Delivery or pickup<select id="oFul"><option value="delivery">Delivery</option><option value="pickup">Pickup at kitchen</option></select></label><label>Pincode<input id="oPin" inputmode="numeric"></label>
      <button class="btn pri wide" id="oPlace">Place order</button></div>`; },
  leads: () => `<button class="btn pri wide" id="lNew">＋ Add lead / retailer / distributor</button>${ST.crm.records.map((r, i) => `<div class="item"><div class="top"><b>${esc(r.name)}</b><span class="badge">${r.kind}</span></div>
    <div class="row"><select id="ls-${i}" style="flex:2">${ST.crm.stages.map((s) => `<option ${s === r.pipeline_stage ? "selected" : ""}>${s}</option>`).join("")}</select><input type="date" id="lf-${i}" value="${r.next_follow_up ?? ""}" style="flex:2"><button class="btn sm" id="lu-${i}">Save</button></div></div>`).join("")}`,
  crm: () => crmDash(),
}, wire: {
  order: () => { const upd = () => { $$("[id^=cq-]").forEach((e) => { e.textContent = cart[e.id.slice(3)] || 0; }); $("#oSub").textContent = rs(Object.entries(cart).reduce((a, [id, q]) => a + q * ST.skus.find((s) => s.id === id).price, 0)); };
    $$("[data-p]").forEach((b) => b.onclick = () => { cart[b.dataset.p] = (cart[b.dataset.p] || 0) + 1; upd(); }); $$("[data-m]").forEach((b) => b.onclick = () => { cart[b.dataset.m] = Math.max(0, (cart[b.dataset.m] || 0) - 1); upd(); });
    $("#oPlace").onclick = async () => { const j = await api("shop/order", { lines: Object.entries(cart).map(([sku, qty]) => ({ sku, qty })), name: $("#oName").value, phone: $("#oPhone").value, pincode: $("#oPin").value, fulfilment: $("#oFul").value }, "Order placed"); if (j) { cart = {}; payShare(j.order.order_id); } }; },
  leads: () => { $("#lNew").onclick = () => sheet(`<h2>Add to the CRM</h2><div class="form"><label>Type<select id="nK"><option value="lead">Lead</option><option value="retailer">Retailer</option><option value="distributor">Distributor</option></select></label><label>Name<input id="nN"></label><label>Stage<select id="nS">${ST.crm.stages.map((s) => `<option>${s}</option>`).join("")}</select></label><label>Next follow-up<input type="date" id="nF"></label><label>Source<select id="nSrc"><option>Website</option><option>Referral</option><option>Farmers Market</option><option>Retail Partner</option><option>Distributor</option><option>Other</option></select></label><button class="btn pri wide" id="nGo">Add</button></div>`,
      () => { $("#nGo").onclick = async () => { if (await api("crm", { kind: $("#nK").value, name: $("#nN").value, stage: $("#nS").value, follow: $("#nF").value, source: $("#nSrc").value }, "Added")) closeSheet(); }; });
    ST.crm.records.forEach((r, i) => { $("#lu-" + i).onclick = () => api("crm/update", { name: r.name, stage: $("#ls-" + i).value, follow: $("#lf-" + i).value }, "Saved"); }); },
} };
function payShare(id) { const o = ST.orders.find((x) => x.order_id === id); if (!o) return;
  sheet(`<h2>Order ${o.order_id}</h2><p>${rs(o.total)} · ${badge(o.pay.status)}</p><div class="note info">Send this UPI link to the customer, or let them scan the QR on the console. Reference <b class="mono">${o.pay.ref}</b>.</div>
    <div class="row"><button class="btn wide" id="shL">Copy payment link</button></div>${ST.upi.sample ? '<p class="small muted">The company UPI ID is still a sample.</p>' : ""}
    ${o.pay.status === "created" ? `<label>Customer paid? Enter the 12-digit UTR<input id="shU" inputmode="numeric"></label><button class="btn ok wide" id="shP">Mark paid</button>` : ""}<button class="btn wide" onclick="document.getElementById('sheet').classList.remove('open')">Done</button>`,
  () => { $("#shL").onclick = () => { navigator.clipboard?.writeText(o.pay.link).catch(() => {}); toast("Link copied", "ok"); }; if ($("#shP")) $("#shP").onclick = async () => { if (await api("payments/manual", { payment_id: o.payment_id, utr: $("#shU").value.trim() }, "Marked paid")) closeSheet(); }; }); }

APPS.support = { tabs: [["tickets", "🎧", "Tickets"], ["chat", "💬", "Chat"], ["orders", "🔎", "Orders"]], views: {
  tickets: () => { const T = ST.tickets; if (!T) return notReady("tickets");
    return `<button class="btn pri wide" id="tNew">＋ New ticket</button>${T.list.slice().reverse().map((t) => `<div class="item" data-t="${t.id}"><div class="top"><b>${esc(t.subject)}</b>${badge(t.status)}</div><div class="muted small">${t.id} · ${esc(t.customer)} · ${t.channel}${t.agent ? " · " + esc(t.agent) : ""}</div>${T.overdue.includes(t.id) ? '<span class="badge err">first reply overdue</span>' : ""}</div>`).join("") || '<div class="empty">No tickets.</div>'}`; },
  chat: () => `<div class="note info">Chat as a customer to test the order and refund assistant.</div><div class="card chat">${chat.filter((m) => m.who !== "tool").map((m) => `<div class="msg ${m.who === "user" ? "me" : "them"}">${esc(m.text)}</div>`).join("") || '<p class="muted small">e.g. “I want a refund for WEB-00002, the pack was broken”</p>'}</div>
    <div class="row"><input id="cIn" placeholder="Message" style="flex:1"><button class="btn pri" id="cGo">Send</button></div><button class="btn wide" id="cNew">New conversation</button>`,
  orders: () => { const q = ($("#qO")?.value ?? "").toLowerCase(); const list = ST.orders.filter((o) => !q || (o.order_id + o.name + o.phone).toLowerCase().includes(q));
    return `<input id="qO" placeholder="Search order number, name or phone" value="${esc(q)}">${list.map(orderLine).join("") || '<div class="empty">No order found.</div>'}`; },
}, wire: {
  tickets: () => { if (!ST.tickets) return;
    $("#tNew").onclick = () => sheet(`<h2>New ticket</h2><div class="form"><label>Customer<input id="tC"></label><label>Phone<input id="tP" inputmode="tel"></label><label>Subject<input id="tS"></label><label>Channel<select id="tCh"><option value="phone">Phone</option><option value="chat">Chat</option><option value="email">Email</option><option value="walk-in">Walk-in</option></select></label><label>Order (optional)<input id="tO" placeholder="WEB-00001"></label><button class="btn pri wide" id="tGo">Open ticket</button></div>`,
      () => { $("#tGo").onclick = async () => { if (await api("tickets", { customer: $("#tC").value, phone: $("#tP").value, subject: $("#tS").value, channel: $("#tCh").value, order_id: $("#tO").value }, "Ticket opened")) closeSheet(); }; });
    $$("[data-t]").forEach((el) => el.onclick = () => ticketSheet(el.dataset.t)); },
  chat: () => { const go = async () => { const t = $("#cIn").value; if (!t.trim()) return; const j = await api("chat", { session: chatSession, text: t }); if (j) { chat = j.chat.msgs; render(); } }; $("#cGo").onclick = go; $("#cIn").onkeydown = (e) => { if (e.key === "Enter") go(); }; $("#cNew").onclick = async () => { await api("chat/reset", { session: chatSession }); chat = []; render(); }; },
  orders: () => { $("#qO").oninput = () => { const v = $("#qO").value; render(); const i = $("#qO"); i.focus(); i.setSelectionRange(v.length, v.length); }; $$("[data-ord]").forEach((el) => el.onclick = () => orderSheet(el.dataset.ord)); },
} };
function ticketSheet(id) { const t = ST.tickets.list.find((x) => x.id === id); if (!t) return;
  sheet(`<h2>${esc(t.subject)}</h2><div class="row">${badge(t.status)}<span class="muted small">${t.id} · ${esc(t.customer)}${t.phone ? ` · <a href="tel:${esc(t.phone)}">${esc(t.phone)}</a>` : ""}</span></div>
    <div class="chat">${t.messages.map((m) => `<div class="msg them"><b class="small">${esc(m.by)}</b><br>${esc(m.text)}</div>`).join("") || '<p class="muted small">No replies yet.</p>'}</div>
    ${t.status !== "resolved" ? `${t.status === "open" ? '<button class="btn wide" id="tkA">Assign to me</button>' : ""}<label>Reply<textarea id="tkR" rows="3"></textarea></label><button class="btn pri wide" id="tkS">Send reply</button><label>Resolution note<input id="tkN"></label><button class="btn ok wide" id="tkV">Resolve</button>` : `<p class="small">Resolved: ${esc(t.resolution)}</p><button class="btn wide" id="tkO">Reopen</button>`}`,
  () => { const re = () => ticketSheet(id);
    if ($("#tkA")) $("#tkA").onclick = async () => { if (await api("tickets/assign", { id }, "Assigned to you")) re(); };
    if ($("#tkS")) $("#tkS").onclick = async () => { if (await api("tickets/reply", { id, text: $("#tkR").value }, "Reply sent")) re(); };
    if ($("#tkV")) $("#tkV").onclick = async () => { if (await api("tickets/resolve", { id, note: $("#tkN").value }, "Resolved")) closeSheet(); };
    if ($("#tkO")) $("#tkO").onclick = async () => { if (await api("tickets/reopen", { id }, "Reopened")) re(); }; }); }
function orderSheet(id) { const o = ST.orders.find((x) => x.order_id === id); const d = ST.deliveries?.find((x) => x.order_id === id);
  sheet(`<h2>Order ${o.order_id}</h2><div>${esc(o.name)} · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a></div><div class="small">${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(", ")} · <b>${rs(o.total)}</b></div><div class="row">${badge(o.pay.status)}${d ? badge(d.status) : ""}</div>
    ${d?.code ? `<div class="card"><div class="muted small">Delivery code to give the customer</div><div class="code">${d.code}</div></div>` : ""}
    ${o.status === "paid" ? '<label>Refund reason<input id="rfR" placeholder="e.g. pack arrived broken"></label><button class="btn danger wide" id="rfG">Request refund</button><p class="small muted">Finance approves every refund.</p>' : ""}`,
  () => { if ($("#rfG")) $("#rfG").onclick = async () => { if (await api("refunds/request", { order_id: id, reason: $("#rfR").value }, "Refund request sent to finance")) closeSheet(); }; }); }

// payment screenshots from the shop app: finance confirms (the UTR the OCR read) or rejects with a note
function mClaims() {
  const open = (ST.claims ?? []).filter((c) => c.state === "to_verify");
  if (!open.length) return "";
  return `<div class="card"><b>Payment screenshots to check (${open.length})</b></div>` + open.map((c) => { const o = ST.orders.find((x) => x.order_id === c.order_id); return `<div class="card" style="display:flex;gap:10px">
    <img src="/api/claims/image?id=${esc(c.id)}" alt="Screenshot" style="width:72px;height:128px;object-fit:cover;object-position:top;border-radius:8px;border:1px solid var(--line)">
    <div style="flex:1;display:grid;gap:4px;font-size:13.5px"><div><b>${esc(c.order_id)}</b> · ${o ? esc(o.name) : ""}</div><div>UTR <b>${esc(c.utr ?? "—")}</b> · ${c.amount != null ? rs(c.amount) : "?"} of ${o ? rs(o.total) : "?"}</div>
      ${c.problems.length ? `<div style="color:#a16207">${c.problems.map(esc).join("<br>")}</div>` : '<div style="color:#2d6a3e">Matches the order</div>'}
      <button class="btn ok" data-mc-ok="${esc(c.id)}" ${c.utr ? "" : "disabled"}>Confirm paid</button><input id="mcn-${esc(c.id)}" placeholder="Note to reject"><button class="btn" data-mc-no="${esc(c.id)}">Reject</button></div></div>`; }).join("");
}
function wireMClaims() {
  document.querySelectorAll("[data-mc-ok]").forEach((b) => b.onclick = () => api("claims/decide", { id: b.dataset.mcOk, decision: "confirmed" }, "Payment confirmed"));
  document.querySelectorAll("[data-mc-no]").forEach((b) => b.onclick = () => api("claims/decide", { id: b.dataset.mcNo, decision: "rejected", note: $("#mcn-" + b.dataset.mcNo).value }, "Screenshot rejected"));
}
function payWire() { APPS.finance.wire.payOld(); }
APPS.finance = { tabs: [["today", "📊", "Today"], ["pay", "💳", "Payments"], ["bank", "🏦", "Bank"], ["refunds", "↩️", "Refunds"]], views: {
  today: () => { const f = ST.finance; return `${notReady("finance")}${f ? `<div class="kpis"><div class="kpi"><b>${rs(f.grossInr)}</b><span>received today</span></div><div class="kpi"><b>${rs(f.refundsInr)}</b><span>refunded</span></div><div class="kpi"><b>${rs(f.netInr)}</b><span>net sales</span></div><div class="kpi"><b>${rs(f.gstInr)}</b><span>GST inside (18%)</span></div></div>
    <div class="card"><h2>Still to collect</h2><p><b>${rs(f.pendingInr)}</b> from ${f.pending} order(s)</p></div>` : ""}
    <div class="card"><h2>Go-live checklist</h2>${ST.readiness.map((r) => `<div class="row small" style="padding:4px 0">${r.status === "done" ? "✅" : "⏳"}<span style="flex:1">${esc(r.label)}</span></div>`).join("")}</div>`; },
  pay: () => mClaims() + ST.orders.filter((o) => o.pay.status === "created").map((o) => `${orderLine(o)}<div class="row"><input id="u-${o.order_id}" placeholder="12-digit UTR" inputmode="numeric" style="flex:1"><button class="btn ok sm" id="up-${o.order_id}">Mark paid</button></div>`).join("") || '<div class="empty">Nothing waiting for payment.</div>',
  bank: () => `<div class="card form"><label>Bank statement (CSV from the bank)<input type="file" id="bF" accept=".csv,text/csv"></label><textarea id="bT" rows="4" placeholder="or paste the statement here"></textarea><button class="btn wide" id="bS">Fill a sample statement</button><button class="btn pri wide" id="bM">Match payments</button></div>
    ${rec ? `<div class="card"><h2>✅ Paid (${rec.paid.length})</h2>${rec.paid.map((p) => `<div class="small">${p.order_id} · ${rs(p.amount)}</div>`).join("") || '<p class="small muted">none</p>'}</div>
    <div class="card"><h2>🔎 To confirm (${rec.probable.length})</h2>${rec.probable.map((p, i) => `<div class="item"><div class="small">${esc(p.narration)}</div><div class="row"><b>${rs(p.amount)}</b> → ${p.order_id}<span class="sp"></span><button class="btn ok sm" id="bc-${i}">Confirm</button></div></div>`).join("") || '<p class="small muted">none</p>'}</div>
    <div class="card"><h2>⚠️ Not matched (${rec.unmatched.length})</h2>${rec.unmatched.map((u) => `<div class="small">${esc(u.narration)} · ${rs(u.amount)}<br><span class="muted">${esc(u.why)}</span></div>`).join("") || '<p class="small muted">none</p>'}</div>` : ""}`,
  refunds: () => ST.refunds.slice().reverse().map((r) => `<div class="item"><div class="top"><b class="mono">${r.id}</b>${badge(r.status)}</div><div class="small">${r.order_id} · ${esc(r.reason)} · <b>${rs(r.amount_paise / 100)}</b></div>
    ${r.status === "pending_approval" ? `<input id="fn-${r.id}" placeholder="Note (needed to reject)"><div class="row"><button class="btn ok sm" id="fa-${r.id}">Approve</button><button class="btn danger sm" id="fr-${r.id}">Reject</button></div>` : r.status === "approved" ? `<input id="fu-${r.id}" placeholder="UTR of the refund you sent" inputmode="numeric"><button class="btn pri sm" id="fs-${r.id}">Record refund sent</button>` : ""}</div>`).join("") || '<div class="empty">No refund requests.</div>',
}, wire: {
  pay: () => { wireMClaims(); payWire(); },
  payOld: () => ST.orders.forEach((o) => { const b = $("#up-" + o.order_id); if (b) b.onclick = () => api("payments/manual", { payment_id: o.payment_id, utr: $("#u-" + o.order_id).value.trim() }, `${o.order_id} paid`); }),
  bank: () => { $("#bF").onchange = async (e) => { const f = e.target.files[0]; if (f) $("#bT").value = await f.text(); };
    $("#bS").onclick = () => { const p = ST.orders.filter((o) => o.pay.status === "created"), d = new Date().toLocaleDateString("en-GB").replace(/\/(\d{2})(\d{2})$/, "/$2"), n = String(Date.now()).slice(-8);
      $("#bT").value = ["Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance", ...(p[0] ? [`${d},UPI-${p[0].name.split(" ")[0].toUpperCase()}-${p[0].pay.ref.replace(/-/g, "")}-6123${n},6123${n},${d},,${p[0].total.toFixed(2)},25000.00`] : []), ...(p[1] ? [`${d},UPI-${p[1].name.split(" ")[0].toUpperCase()}-COOKIES-6987${n},6987${n},${d},,${p[1].total.toFixed(2)},26000.00`] : []), `${d},UPI-UNKNOWN-6555${n},6555${n},${d},,123.00,26123.00`].join("\n"); };
    $("#bM").onclick = async () => { const j = await api("payments/statement", { csv: $("#bT").value }, "Statement matched"); if (j) { rec = j.result; render(); } };
    (rec?.probable ?? []).forEach((p, i) => { $("#bc-" + i).onclick = async () => { if (await api("payments/manual", { payment_id: p.payment_id, utr: p.utr }, "Confirmed")) { rec.probable.splice(i, 1); rec.paid.push(p); render(); } }; }); },
  refunds: () => ST.refunds.forEach((r) => { const a = $("#fa-" + r.id), j = $("#fr-" + r.id), s = $("#fs-" + r.id);
    if (a) a.onclick = () => api("refunds/decide", { id: r.id, decision: "approved", note: $("#fn-" + r.id).value }, "Approved — send the money"); if (j) j.onclick = () => api("refunds/decide", { id: r.id, decision: "rejected", note: $("#fn-" + r.id).value }, "Rejected");
    if (s) s.onclick = () => api("refunds/paid", { id: r.id, utr: $("#fu-" + r.id).value.trim() }, "Refund recorded"); }),
} };

const mmss = (ms) => { if (ms <= 0) return "0:00"; const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
APPS.procurement = { tabs: [["auctions", "📉", "Auctions"], ["vendors", "🤝", "Vendors"], ["reports", "🧪", "Lab"], ["pickups", "📦", "Pickups"]], views: {
  auctions: () => `<button class="btn pri wide" id="aNew">＋ Start an auction</button>${ST.auctions.map((a) => `<div class="card"><div class="row"><b style="flex:1">${a.id} · ${esc(a.item)}</b>${a.state === "open" ? `<span class="clock" data-close="${a.closesAt}">${mmss(a.closesAt - Date.now())}</span>` : badge(a.state)}</div>
    <div class="row" style="margin:6px 0"><span class="muted small">Best</span><b style="font:700 26px 'Space Grotesk'">${a.best ? rs(a.best.priceInr) : "—"}</b><span class="small">${a.best ? esc(a.best.vendor) : ""}</span></div>
    ${a.state === "closed" ? `<div class="note ${a.result.winner ? "ok" : ""}">${a.result.winner ? `🏆 ${esc(a.result.winner)} at ${rs(a.result.priceInr)}/kg` : esc(a.result.reason)}</div>` : ""}
    ${a.state === "open" ? `<div class="row"><button class="btn sm" data-bid="${a.id}">Enter a phone bid</button><button class="btn sm" data-end="${a.id}">End now</button><button class="btn danger sm" data-cancel="${a.id}">Cancel</button></div>` : ""}
    <div class="small muted" style="margin-top:6px">${a.bids.slice(0, 4).map((b) => `${esc(b.vendor)} ${rs(b.priceInr)}`).join(" · ")}</div></div>`).join("") || '<div class="empty">No auctions yet.</div>'}`,
  vendors: () => `<button class="btn pri wide" id="vNew">＋ Add vendor</button>${ST.vendors.map((v) => `<div class="item"><div class="top"><b>${esc(v.name)}</b>${v.qualified ? '<span class="badge ok">can bid</span>' : '<span class="badge">not qualified</span>'}</div><div class="small muted">${esc(v.materials)} · ${esc(v.phone)}</div><button class="btn sm" data-q="${v.id}" data-v="${v.qualified ? 0 : 1}">${v.qualified ? "Stop bidding" : "Qualify"}</button></div>`).join("")}`,
  reports: () => `<button class="btn pri wide" id="rNew">＋ Upload a report</button>${ST.reports.map((r) => `<div class="item"><div class="top"><b>${esc(r.rawMaterial)} · ${esc(r.batchNo)}</b>${badge(r.status)}</div><div class="small muted">${esc(ST.vendors.find((v) => v.id === r.vendorId)?.name)} · ${esc(r.labName)} · ${esc(r.reportDate)}</div><div class="small">${Object.entries(r.results).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(" · ")}</div>
    ${r.status === "pending_review" ? `<input id="rn-${r.id}" placeholder="Note (needed to reject)"><div class="row"><button class="btn ok sm" id="ra-${r.id}">Accept</button><button class="btn danger sm" id="rr-${r.id}">Reject</button></div>` : ""}</div>`).join("")}`,
  pickups: () => `<button class="btn pri wide" id="pNew">＋ Book a pickup</button>${ST.pickups.map((p) => `<div class="item"><div class="top"><b>${p.id} · ${esc(p.vendor)}</b>${badge(p.transport ? p.transport.status : p.status)}</div><div class="small muted">${esc(p.purchaseOrder)} · ${p.kg} kg · ${p.window.date} ${p.window.start}–${p.window.end} · ${p.mode === "company_fleet" ? "our EV" : "vendor brings it"}</div></div>`).join("")}`,
}, wire: {
  auctions: () => { $("#aNew").onclick = () => sheet(`<h2>Start an auction</h2><div class="form"><label>What to buy<input id="nI"></label><label>Quantity (kg)<input id="nQ" type="number"></label><label>Runs for (minutes)<input id="nM" type="number" value="10"></label><button class="btn pri wide" id="nGo">Open auction</button></div>`, () => { $("#nGo").onclick = async () => { if (await api("auctions", { item: $("#nI").value, qtyKg: $("#nQ").value, minutes: $("#nM").value }, "Auction is live")) closeSheet(); }; });
    $$("[data-bid]").forEach((b) => b.onclick = () => { const a = ST.auctions.find((x) => x.id === b.dataset.bid); sheet(`<h2>Phone bid · ${a.id}</h2><div class="form"><label>Vendor<select id="bV">${a.qualified.map((v) => `<option>${esc(v)}</option>`).join("")}</select></label><label>Price per kg<input id="bP" type="number" step="0.1"></label><button class="btn pri wide" id="bGo">Place bid</button></div>`, () => { $("#bGo").onclick = async () => { if (await api("auctions/bid", { id: a.id, vendor: $("#bV").value, price: $("#bP").value }, "Bid accepted")) closeSheet(); }; }); });
    $$("[data-end]").forEach((b) => b.onclick = () => api("auctions/end", { id: b.dataset.end }, "Auction closed")); $$("[data-cancel]").forEach((b) => b.onclick = () => { if (confirm("Cancel this auction?")) api("auctions/cancel", { id: b.dataset.cancel }, "Cancelled"); }); },
  vendors: () => { $("#vNew").onclick = () => sheet(`<h2>Add vendor</h2><div class="form"><label>Name<input id="vN"></label><label>Supplies<input id="vM"></label><label>Phone<input id="vP" inputmode="tel"></label><label class="row" style="grid-template-columns:auto 1fr"><input type="checkbox" id="vQ" style="width:auto;min-height:0"> Can bid</label><button class="btn pri wide" id="vGo">Add</button></div>`, () => { $("#vGo").onclick = async () => { if (await api("vendors", { name: $("#vN").value, materials: $("#vM").value, phone: $("#vP").value, qualified: $("#vQ").checked }, "Vendor added")) closeSheet(); }; });
    $$("[data-q]").forEach((b) => b.onclick = () => api("vendors/qualify", { id: b.dataset.q, qualified: b.dataset.v === "1" }, "Saved")); },
  reports: () => { ST.reports.forEach((r) => { if ($("#ra-" + r.id)) { $("#ra-" + r.id).onclick = () => api("reports/review", { id: r.id, decision: "accepted", note: $("#rn-" + r.id).value }, "Accepted"); $("#rr-" + r.id).onclick = () => api("reports/review", { id: r.id, decision: "rejected", note: $("#rn-" + r.id).value }, "Rejected"); } });
    $("#rNew").onclick = () => sheet(`<h2>Upload a lab report</h2><div class="form"><label>Vendor<select id="uV">${ST.vendors.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join("")}</select></label><label>Raw material<input id="uM"></label><label>Batch<input id="uB"></label><label>Lab<input id="uL"></label><label>Report date<input type="date" id="uD"></label><label>Results (test: value per line)<textarea id="uR" rows="3"></textarea></label><label>File (PDF/JPG/PNG)<input type="file" id="uF" accept=".pdf,.jpg,.jpeg,.png" capture="environment"></label><button class="btn pri wide" id="uGo">Upload</button></div>`,
      () => { $("#uGo").onclick = async () => { const f = $("#uF").files[0]; if (!f) return toast("Choose or photograph the report", "err"); const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
        const results = Object.fromEntries($("#uR").value.split("\n").map((l) => l.split(":")).filter((p) => p.length > 1 && p[0].trim()).map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
        if (await api("reports", { vendorId: $("#uV").value, rawMaterial: $("#uM").value, batchNo: $("#uB").value, labName: $("#uL").value, reportDate: $("#uD").value, fileName: f.name, sizeBytes: f.size, sha256: sha, results }, "Uploaded for review")) closeSheet(); }; }); },
  pickups: () => { $("#pNew").onclick = () => sheet(`<h2>Book a pickup</h2><div class="form"><label>Vendor<select id="kV">${ST.vendors.map((v) => `<option>${esc(v.name)}</option>`).join("")}</select></label><label>Purchase order<input id="kPO"></label><label>Weight (kg)<input id="kKg" type="number"></label><label>Area<select id="kPin">${Object.entries(ST.pins).map(([p, x]) => `<option value="${p}">${x[0]}</option>`).join("")}</select></label><label>Date<input type="date" id="kD" value="${ST.today}"></label><div class="row"><label style="flex:1">From<input type="time" id="kS" value="09:00"></label><label style="flex:1">To<input type="time" id="kE" value="11:00"></label></div><label>How it comes<select id="kMo"><option value="company_fleet">Our EV collects it</option><option value="vendor_transport">Vendor brings it</option></select></label><button class="btn pri wide" id="kGo">Book</button></div>`,
    () => { $("#kGo").onclick = async () => { if (await api("pickups", { vendor: $("#kV").value, po: $("#kPO").value, kg: $("#kKg").value, pincode: $("#kPin").value, date: $("#kD").value, start: $("#kS").value, end: $("#kE").value, mode: $("#kMo").value }, "Pickup booked")) closeSheet(); }; }); },
} };
setInterval(() => { if (!ST || tab !== "auctions") return; let ended = false; $$(".clock[data-close]").forEach((c) => { const ms = +c.dataset.close - Date.now(); c.textContent = mmss(ms); if (ms <= 0) ended = true; }); if (ended) req("state").then((s) => { if (s.state) { ST = s.state; render(); } }); }, 500);

APPS.delivery = { tabs: [["today", "🚚", "Deliveries"], ["route", "🗺️", "Route"], ["done", "✅", "Done"]], views: {
  today: () => { if (!ST.deliveries) return notReady("delivery"); const open = ST.deliveries.filter((d) => d.status !== "delivered");
    return `<div class="kpis"><div class="kpi"><b>${open.length}</b><span>to deliver</span></div><div class="kpi"><b>${ST.deliveries.filter((d) => d.status === "delivered").length}</b><span>delivered</span></div></div>
    ${open.map((d) => `<div class="item"><div class="top"><b>${esc(d.customer)}</b>${badge(d.status)}</div><div class="small">${d.order_id} · ${d.packs} packs · ${esc(d.address)}${d.van ? " · " + d.van : ""}</div>
      <div class="row"><a class="btn sm" href="tel:${esc(d.phone)}">📞 Call</a><a class="btn sm" target="_blank" rel="noopener" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(d.address + " Visakhapatnam")}">🧭 Map</a>
      ${d.status === "packed" ? `<select id="dv-${d.order_id}" style="flex:1;min-height:36px;padding:6px">${ST.fleet.map((v) => `<option>${v.id}</option>`).join("")}</select><button class="btn pri sm" data-go="${d.order_id}">Start</button>` : ""}
      ${d.status === "failed" || d.status === "needs_call" ? `<button class="btn sm" data-retry="${d.order_id}">Try again</button>${d.reason ? `<span class="small muted">${esc(d.reason)}</span>` : ""}` : ""}</div>
      ${d.status === "out_for_delivery" ? `<div class="row"><input id="dc-${d.order_id}" placeholder="Customer's 4-digit code" inputmode="numeric" maxlength="4" style="flex:1"><button class="btn ok sm" data-done="${d.order_id}">Delivered</button></div><button class="btn danger sm" data-fail="${d.order_id}">Not delivered…</button>${d.tries ? `<span class="small muted">${d.tries} wrong code(s)</span>` : ""}` : ""}</div>`).join("") || '<div class="empty">Nothing to deliver. Paid delivery orders appear here.</div>'}`; },
  route: () => `${ST.plan ? "" : '<button class="btn pri wide" id="rPlan">Plan today\'s routes</button>'}${plannedCard()}`,
  done: () => (ST.deliveries ?? []).filter((d) => d.status === "delivered").map((d) => `<div class="item"><div class="top"><b>${esc(d.customer)}</b>${badge(d.status)}</div><div class="small muted">${d.order_id} · ${d.history.at(-1)?.at ? new Date(d.history.at(-1).at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : ""}</div></div>`).join("") || '<div class="empty">No deliveries yet today.</div>',
}, wire: {
  today: () => { $$("[data-go]").forEach((b) => b.onclick = () => api("deliveries/dispatch", { order_id: b.dataset.go, van: $("#dv-" + b.dataset.go).value }, "On the way"));
    $$("[data-done]").forEach((b) => b.onclick = () => api("deliveries/deliver", { order_id: b.dataset.done, code: $("#dc-" + b.dataset.done).value }, "Delivered ✓"));
    $$("[data-retry]").forEach((b) => b.onclick = () => api("deliveries/retry", { order_id: b.dataset.retry }, "Back in the van list"));
    $$("[data-fail]").forEach((b) => b.onclick = () => sheet(`<h2>Not delivered</h2><div class="form"><label>Why?<select id="fR"><option>Customer not at home</option><option>Wrong address</option><option>Customer refused</option><option>Could not reach the customer</option></select></label><button class="btn danger wide" id="fGo">Save</button></div>`, () => { $("#fGo").onclick = async () => { if (await api("deliveries/fail", { order_id: b.dataset.fail, reason: $("#fR").value }, "Saved")) closeSheet(); }; })); },
  route: () => { if ($("#rPlan")) $("#rPlan").onclick = () => api("fleet/plan", { date: ST.today }, "Route planned"); },
} };

APPS.transport = { tabs: [["vans", "🚐", "Vans"], ["routes", "🗺️", "Routes"], ["pickups", "📦", "Pickups"]], views: {
  vans: () => ST.fleet.map((v) => `<div class="card"><div class="row"><b style="flex:1">${v.id}</b><span class="badge">${v.status}</span></div><div class="prog" style="margin:8px 0"><i style="width:${v.socPct}%"></i></div><div class="small">Battery ${v.socPct}% · range ${v.rangeKm} km · payload ${v.payloadKg} kg</div><div class="small muted">Plate: ${esc(v.registration)}</div></div>`).join(""),
  routes: () => `<div class="row"><input type="date" id="tD" value="${ST.plan?.date ?? ST.today}" style="flex:1"><button class="btn pri" id="tPlan">Plan routes</button></div>${ST.plan ? `<div class="note ok small">${esc(ST.plan.engine)} · ${ST.plan.km} km${ST.plan.minutes ? ` · ${ST.plan.minutes} min` : ""} · ${ST.plan.unassigned.length ? ST.plan.unassigned.length + " not assigned" : "every stop covered"}</div>` : ""}${plannedCard()}`,
  pickups: () => ST.pickups.map((p) => `<div class="item"><div class="top"><b>${p.id} · ${esc(p.vendor)}</b>${badge(p.transport ? p.transport.status : p.status)}</div><div class="small muted">${p.kg} kg · ${p.window.date} ${p.window.start}–${p.window.end} · ${p.mode === "company_fleet" ? "our EV" : "vendor brings it"}${p.vehicle ? " · " + p.vehicle : ""}</div>
    ${p.mode === "company_fleet" && (p.status === "scheduled" || p.status === "assigned") ? `<div class="row"><select id="tv-${p.id}" style="flex:1;min-height:36px;padding:6px">${ST.fleet.map((v) => `<option ${v.id === p.vehicle ? "selected" : ""}>${v.id}</option>`).join("")}</select><button class="btn sm" data-as="${p.id}">Assign</button>${p.status === "assigned" ? `<button class="btn ok sm" data-col="${p.id}">Collected</button>` : ""}</div>` : ""}
    ${p.transport ? `<div class="row">${p.transport.next.filter((s) => s !== "cancelled").map((s) => `<button class="btn sm" data-adv="${p.id}" data-s="${s}">Mark ${s.replace("_", " ")}</button>`).join("")}</div>` : ""}</div>`).join(""),
}, wire: {
  routes: () => { $("#tPlan").onclick = () => api("fleet/plan", { date: $("#tD").value }, "Routes planned"); },
  pickups: () => { $$("[data-as]").forEach((b) => b.onclick = () => api("pickups/assign", { id: b.dataset.as, vehicle: $("#tv-" + b.dataset.as).value }, "Van assigned")); $$("[data-col]").forEach((b) => b.onclick = () => api("pickups/collect", { id: b.dataset.col }, "Collected")); $$("[data-adv]").forEach((b) => b.onclick = () => api("transport/advance", { id: b.dataset.adv, status: b.dataset.s }, "Updated")); },
} };

APPS.owner = { tabs: [["home", "🏠", "Home"], ["people", "🪪", "People"], ["crm", "📊", "CRM"], ["teams", "🧩", "Teams"]], views: {
  home: () => { const paid = ST.orders.filter((o) => o.pay.status === "paid"), waitU = (ST.users ?? []).filter((u) => u.status === "pending").length;
    return `<div class="kpis"><div class="kpi"><b>${ST.orders.length}</b><span>orders</span></div><div class="kpi"><b>${rs(paid.reduce((a, o) => a + o.total, 0))}</b><span>paid</span></div><div class="kpi"><b>${ST.refunds.filter((r) => r.status === "pending_approval").length}</b><span>refunds waiting</span></div><div class="kpi"><b>${waitU}</b><span>accounts to approve</span></div></div>
    ${waitU ? '<button class="btn pri wide" data-tab="people">Approve new accounts</button>' : ""}<div class="card"><h2>Activity</h2>${ST.log.slice(0, 8).map((l) => `<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--line)">${esc(l.msg)}</div>`).join("")}</div>
    <p class="small muted">The full desktop console is at <a href="/">/</a>.</p>`; },
  people: () => (ST.users ?? []).map((u) => `<div class="item"><div class="top"><b>${esc(u.name)}</b>${badge(u.status)}</div><div class="small muted">${esc(u.login)} · ${esc(ROLES[u.role]?.label)}</div>
    ${u.id === ME.id ? '<span class="small muted">This is you.</span>' : `<div class="row"><select id="ur-${u.id}" style="flex:1;min-height:36px;padding:6px">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${r.label}</option>`).join("")}</select>
      ${u.status === "active" ? `<button class="btn sm" data-ur="${u.id}">Save role</button><button class="btn danger sm" data-off="${u.id}">Switch off</button>` : `<button class="btn ok sm" data-on="${u.id}">${u.status === "pending" ? "Approve" : "Switch on"}</button>`}</div>`}</div>`).join(""),
  crm: () => crmDash(),
  teams: () => `<div class="note info">Open any team's app to see what they see. You keep owner rights.</div>${Object.entries(ROLES).filter(([k]) => k !== "owner").map(([k, r]) => `<button class="btn wide" data-as="${k}" style="text-align:left"><b>${r.label}</b><br><span class="small muted">${r.app}</span></button>`).join("")}`,
}, wire: {
  home: () => $$("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); }),
  people: () => { $$("[data-on]").forEach((b) => b.onclick = () => api("users/decide", { id: b.dataset.on, status: "active", role: $("#ur-" + b.dataset.on).value }, "Account approved")); $$("[data-off]").forEach((b) => b.onclick = () => { if (confirm("Switch this account off? They are signed out at once.")) api("users/decide", { id: b.dataset.off, status: "disabled" }, "Switched off"); }); $$("[data-ur]").forEach((b) => b.onclick = () => api("users/decide", { id: b.dataset.ur, role: $("#ur-" + b.dataset.ur).value }, "Role saved")); },
  teams: () => $$("[data-as]").forEach((b) => b.onclick = async () => { asRole = b.dataset.as; tab = null; await refresh(); render(); }),
} };

// ---------- shell ----------
function counts(r) { return { tickets: ST.tickets?.overdue.length, pay: ST.orders.filter((o) => o.pay.status === "created").length, refunds: ST.refunds.filter((x) => x.status === "pending_approval" || x.status === "approved").length,
  today: r === "delivery" ? ST.deliveries?.filter((d) => d.status !== "delivered").length : undefined, reports: ST.reports.filter((x) => x.status === "pending_review").length, people: (ST.users ?? []).filter((u) => u.status === "pending").length }; }
function render() {
  const app = $("#app");
  if (!ME) { app.innerHTML = loginView(); wireLogin(); return; }
  if (!ST) return;
  const r = role(), A = APPS[r]; if (!A) { app.innerHTML = `<div class="login"><p>No app for this role.</p></div>`; return; }
  if (!tab || !A.views[tab]) tab = A.tabs[0][0];
  if (map) { map.remove(); map = null; }
  const c = counts(r);
  app.innerHTML = `<header class="bar"><div class="t"><h1>${esc(ROLES[r].label)}</h1><small>${esc(ME.name)} · Oat &amp; Ember${asRole ? " · viewing as owner" : ""}</small></div>${installEvt ? '<button id="inst">Install</button>' : ""}${asRole ? '<button id="back">Owner</button>' : ""}<button id="out">Sign out</button></header>
    <main>${A.views[tab]()}</main>
    <nav class="tabs">${A.tabs.map(([id, ic, label]) => `<button data-nav="${id}" class="${tab === id ? "on" : ""}"><span>${ic}</span>${label}${c[id] ? `<i class="dot">${c[id]}</i>` : ""}</button>`).join("")}</nav>`;
  $$("[data-nav]").forEach((b) => b.onclick = async () => { tab = b.dataset.nav; await refresh(); render(); window.scrollTo(0, 0); });
  $("#out").onclick = async () => { await req("auth/logout", {}); ME = null; ST = null; asRole = null; tab = null; render(); };
  if ($("#back")) $("#back").onclick = () => { asRole = null; tab = "teams"; render(); };
  if ($("#inst")) $("#inst").onclick = async () => { installEvt.prompt(); installEvt = null; render(); };
  A.wire?.[tab]?.();
}
boot();
