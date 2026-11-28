// US0448 — Customer app (plain HTML/JS at /m/customer).
// Table QR deep link (?t=<token>) opens the menu for that table; online mode for
// pickup/delivery; cart → one KOT; live ready ranges over SSE (never a single
// minute); UPI test-mode payment; delivery tracking from rider status; order
// updates through the existing notifier.
import {
  sessionFromToken,
  placeTableOrder,
  readyRangeText,
  applyWaitUpdated,
  payUpi,
  callWaiter,
  recordRiderStatus,
  deliveryTracking,
  sendOrderUpdate,
  TABLE_QR_BASE_URL,
} from '../../../../src/modules/customer-session.ts';

const params = new URLSearchParams(location.search);
const token = params.get('t');
const mode = params.get('mode') === 'online' ? 'online' : 'table';
const type = params.get('type') === 'delivery' ? 'delivery' : 'pickup';

const MENU = [
  { id: 'dosa', name: 'Masala Dosa', price: 80 },
  { id: 'idli', name: 'Idli Sambar (2)', price: 60 },
  { id: 'coffee', name: 'Filter Coffee', price: 30 },
];

const state = {
  session: null,
  cart: [],
  order: null,
  rangeText: '',
};

function $(id) { return document.getElementById(id); }

function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }

function renderMenu() {
  $('menu-table').textContent = state.session ? `— table ${state.session.table}` : '';
  $('menu-list').innerHTML = '';
  for (const dish of MENU) {
    const row = document.createElement('div');
    row.className = 'dish';
    row.innerHTML = `<span>${dish.name} — ₹${dish.price}</span>` +
      `<span><span class="range" data-dish="${dish.id}">—</span> ` +
      `<button data-add="${dish.id}">Add</button></span>`;
    $('menu-list').appendChild(row);
  }
  $('menu-list').querySelectorAll('button[data-add]').forEach((b) => {
    b.addEventListener('click', () => {
      const dish = MENU.find((d) => d.id === b.dataset.add);
      state.cart.push({ dishId: dish.id, name: dish.name, price: dish.price, qty: 1 });
      renderCart();
      show('cart');
    });
  });
}

function renderCart() {
  $('cart-list').innerHTML = state.cart
    .map((l) => `<div class="dish"><span>${l.name} × ${l.qty}</span><span>₹${l.price * l.qty}</span></div>`)
    .join('');
  $('order-range').textContent = state.rangeText || '—';
}

function placeOrder() {
  const lines = state.cart.map((l) => ({ dishId: l.dishId, name: l.name, qty: l.qty }));
  if (state.session.mode === 'table') {
    state.order = placeTableOrder(state.session, lines);
  } else {
    // Online pickup/delivery goes through the online orders API (E5-S1).
    state.order = { type: state.session.type, items: lines, online: true };
  }
  $('status-text').textContent = `Order placed (${state.session.mode}${state.session.type ? '/' + state.session.type : ''})`;
  show('status');
  $('btn-pay').classList.remove('hidden');
}

function pay() {
  const res = payUpi(state.order?.kot ? 'kot' : 'online', { testMode: true });
  $('pay-result').textContent = res.paid
    ? `Paid via UPI (test mode, ${res.upiId})`
    : `Payment refused: ${res.reason}`;
}

function doCallWaiter() {
  const evt = callWaiter(state.session);
  sendOrderUpdate({ event: evt.event, table: evt.table, at: evt.at });
  $('status-text').textContent = `Waiter called for table ${evt.table}`;
}

function renderTracking(orderId) {
  const events = deliveryTracking(orderId);
  $('tracking-list').innerHTML = events
    .map((e) => `<li>${e.status ?? e.event ?? JSON.stringify(e)}</li>`)
    .join('');
  if (events.length) show('tracking');
}

// Live ready range over SSE — always a range like "10-14 min".
function connectSse() {
  const src = new EventSource('/sse/wait');
  src.addEventListener('wait.updated', (ev) => {
    const payload = JSON.parse(ev.data);
    state.rangeText = applyWaitUpdated(payload);
    document.querySelectorAll('[data-dish]').forEach((el) => { el.textContent = state.rangeText; });
    $('order-range').textContent = state.rangeText;
    $('status-range').textContent = state.rangeText;
  });
  src.addEventListener('rider.status', (ev) => {
    const payload = JSON.parse(ev.data);
    recordRiderStatus(state.order?.id ?? 'current', payload);
    renderTracking(state.order?.id ?? 'current');
  });
}

function init() {
  if (token) {
    state.session = sessionFromToken(token, mode, type);
  } else {
    state.session = sessionFromToken('T1', mode, type);
  }
  renderMenu();
  $('btn-order').addEventListener('click', placeOrder);
  $('btn-pay').addEventListener('click', pay);
  $('btn-call-waiter').addEventListener('click', doCallWaiter);
  $('btn-table').addEventListener('click', () => {
    location.href = `${TABLE_QR_BASE_URL}?t=${state.session.table}`;
  });
  $('btn-online').addEventListener('click', () => {
    location.href = `${location.pathname}?mode=online&type=pickup`;
  });
  connectSse();
}

init();
