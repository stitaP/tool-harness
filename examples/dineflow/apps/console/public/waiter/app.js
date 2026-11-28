/* US0406: waiter phone app — table map, order at the table, KOT send,
   per-dish ready ranges over SSE, mark served, call for bill. */
'use strict';

const state = { tables: [], current: null, cart: [], dishes: [] };

const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

async function loadTables() {
  const { tables } = await api('/api/waiter/tables');
  state.tables = tables;
  renderMap();
}

function renderMap() {
  const map = $('map');
  map.innerHTML = '';
  for (const t of state.tables) {
    const b = document.createElement('button');
    b.className = `table ${t.waiterState}`;
    b.textContent = t.id;
    b.title = `${t.id} — ${t.area} — ${t.waiterState}`;
    b.onclick = () => openTableView(t.id);
    map.appendChild(b);
  }
}

async function openTableView(tableId) {
  state.current = tableId;
  state.cart = [];
  $('map-view').classList.add('hidden');
  $('table-view').classList.remove('hidden');
  $('back').classList.remove('hidden');
  $('table-title').textContent = tableId;
  await refreshTable();
}

async function refreshTable() {
  const t = state.tables.find((x) => x.id === state.current);
  $('table-state').textContent = t ? `${t.area} — ${t.waiterState}` : '';
  renderCart();
  renderDishes();
}

function renderCart() {
  const el = $('cart');
  el.innerHTML = state.cart.length
    ? state.cart.map((l, i) => `<div class="row"><span>${l.quantity}× ${l.name}</span><button class="btn small secondary" data-rm="${i}">remove</button></div>`).join('')
    : '<div class="ready">No items yet</div>';
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { state.cart.splice(Number(b.dataset.rm), 1); renderCart(); }));
}

function renderPicker() {
  const items = [
    { itemId: 'paneer-tikka', name: 'Paneer Tikka', unitPrice: 240 },
    { itemId: 'dal', name: 'Dal', unitPrice: 180 },
  ];
  $('picker').innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = `${it.name} — ₹${it.unitPrice}`;
    b.onclick = () => { state.cart.push({ ...it, quantity: 1 }); renderCart(); };
    $('picker').appendChild(b);
  }
}

function renderDishes() {
  const el = $('dishes');
  if (!state.dishes.length) { el.innerHTML = '<div class="ready">No KOT sent yet</div>'; return; }
  el.innerHTML = state.dishes.map((d) => `
    <div class="row">
      <span class="${d.served ? 'served' : ''}">${d.quantity}× ${d.name}</span>
      <span class="ready">${d.ready ?? ''}</span>
      ${d.served ? '' : `<button class="btn small" data-serve="${d.lineId}">served</button>`}
    </div>`).join('');
  el.querySelectorAll('[data-serve]').forEach((b) => (b.onclick = async () => {
    await api(`/api/waiter/tables/${state.current}/served`, { method: 'POST', body: { lineId: b.dataset.serve } });
    await loadDishes();
  }));
}

async function loadDishes() {
  try {
    const { dishes } = await api(`/api/waiter/tables/${state.current}/dishes`);
    state.dishes = dishes;
  } catch { state.dishes = []; }
  await refreshTable();
}

$('back').onclick = () => {
  $('table-view').classList.add('hidden');
  $('map-view').classList.remove('hidden');
  $('back').classList.add('hidden');
  loadTables();
};

$('send-kot').onclick = async () => {
  if (!state.cart.length) return;
  await api(`/api/waiter/tables/${state.current}/items`, { method: 'POST', body: { lines: state.cart } });
  await api(`/api/waiter/tables/${state.current}/kot`, { method: 'POST' });
  state.cart = [];
  await loadTables();
  await loadDishes();
};

$('call-bill').onclick = async () => {
  await api(`/api/waiter/tables/${state.current}/bill`, { method: 'POST' });
  await loadTables();
  await refreshTable();
};

// Live updates over SSE: ready-time ranges and table states refresh themselves.
function watchEvents() {
  const es = new EventSource('/api/events');
  for (const ev of ['table.opened', 'kot.sent', 'dish.served', 'table.bill_called', 'wait.updated']) {
    es.addEventListener(ev, async () => {
      await loadTables();
      if (state.current) await loadDishes();
    });
  }
}

renderPicker();
loadTables();
watchEvents();
