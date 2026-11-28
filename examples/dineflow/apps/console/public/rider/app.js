// US0443: Rider app screen — assigned delivery orders, pickup ready time,
// live GPS position (Traccar via harness/packs/fleet-traccar), route/ETA
// (harness/packs/routing-vroom-osrm + src/modules/routes.ts), and the
// mark picked up / delivered actions. Live updates arrive over the SSE
// channel as `delivery.position` and `delivery.status` events.
// With no GPS for 2 minutes the customer sees the last position and "updating…".

const state = {
  riderId: localStorage.getItem('riderId') || '',
  orders: [],
  lastPosition: null,
};

function el(id) {
  return document.getElementById(id);
}

function fmtEta(etaMin) {
  if (etaMin === null || etaMin === undefined) return '—';
  return `${etaMin} min`;
}

function render() {
  const list = el('orders');
  if (!list) return;
  if (state.orders.length === 0) {
    list.innerHTML = '<li class="empty">No assigned orders</li>';
    return;
  }
  list.innerHTML = state.orders
    .map((o) => {
      const pos = o.lastPosition;
      const posText = pos
        ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)} (${pos.speedKmh} km/h)${o.stale ? ' — updating…' : ''}`
        : 'waiting for GPS…';
      const actions =
        o.status === 'assigned'
          ? `<button data-action="pickup" data-order="${o.orderId}">Mark picked up</button>`
          : o.status === 'picked_up'
            ? `<button data-action="delivered" data-order="${o.orderId}">Mark delivered</button>`
            : '<span class="done">delivered</span>';
      return `<li data-order="${o.orderId}">
        <strong>${o.orderId}</strong> — ${o.status}
        <div>pickup ready: ${o.pickupReadyAt ?? '—'}</div>
        <div>position: ${posText}</div>
        <div>ETA: ${fmtEta(o.etaMin)}</div>
        ${actions}
      </li>`;
    })
    .join('');
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function refresh() {
  if (!state.riderId) return;
  try {
    state.orders = await api(`/api/tracking/rider/${encodeURIComponent(state.riderId)}`);
    render();
  } catch (err) {
    el('status').textContent = String(err);
  }
}

async function act(action, orderId) {
  try {
    await api(`/api/tracking/orders/${encodeURIComponent(orderId)}/${action}`, {
      riderId: state.riderId,
    });
    await refresh();
  } catch (err) {
    el('status').textContent = String(err);
  }
}

function connectSSE() {
  const source = new EventSource('/events');
  source.addEventListener('delivery.position', (ev) => {
    const p = JSON.parse(ev.data);
    if (p.riderId !== state.riderId) return;
    state.lastPosition = p;
    refresh();
  });
  source.addEventListener('delivery.status', () => refresh());
}

document.addEventListener('DOMContentLoaded', () => {
  el('login').addEventListener('submit', (ev) => {
    ev.preventDefault();
    state.riderId = el('riderId').value.trim();
    localStorage.setItem('riderId', state.riderId);
    el('login').hidden = true;
    el('board').hidden = false;
    refresh();
  });
  el('orders').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (btn) act(btn.dataset.action, btn.dataset.order);
  });
  if (state.riderId) {
    el('riderId').value = state.riderId;
    el('login').hidden = true;
    el('board').hidden = false;
    refresh();
  }
  connectSSE();
});
