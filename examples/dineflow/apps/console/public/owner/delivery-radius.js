// US0445: Owner screen — own delivery within six kilometers.
// Radius setup, rider GPS distance to the store, order eligibility and rider
// dispatch. Plain browser JS talking to the /api routes; live updates arrive
// over the SSE channel (delivery.radius / delivery.eligible / delivery.status).
// The radius math itself lives in src/modules/deliveryRadius.ts (reuses
// haversineKm + the restaurant point from src/modules/online-orders.ts and the
// DeliveryTracker from src/modules/tracking.ts).

const RADIUS_API = '/api/delivery/radius';
const ELIGIBILITY_API = '/api/delivery/eligibility';
const DISPATCH_API = '/api/delivery/dispatch';
const EVENTS_URL = '/api/events';

const state = {
  radiusKm: 6,
  restaurant: null, // TODO_OWNER: owner address / pin code -> src/config/delivery.json
  riders: [], // TODO_OWNER: rider GPS positions (stubbed in tests)
  orders: [], // TODO_OWNER: order drop-off locations
};

function el(id) {
  return document.getElementById(id);
}

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) {
    let message = `${res.status}`;
    try {
      message = (await res.json()).error ?? message;
    } catch { /* keep status */ }
    throw new Error(message);
  }
  return res.json();
}

async function loadRadius() {
  const res = await fetch(RADIUS_API);
  if (res.ok) {
    const data = await res.json();
    state.radiusKm = data.radiusKm;
    state.restaurant = data.restaurant ?? null;
    renderRadius();
  }
}

function renderRadius() {
  el('radius-value').textContent = `${state.radiusKm} km`;
  el('radius-input').value = String(state.radiusKm);
  if (state.restaurant) {
    el('restaurant-point').textContent =
      `restaurant: ${state.restaurant.lat.toFixed(5)}, ${state.restaurant.lng.toFixed(5)}`;
  } else {
    el('restaurant-point').textContent = 'restaurant point: TODO_OWNER (src/config/delivery.json)';
  }
}

async function saveRadius() {
  const km = Number(el('radius-input').value);
  try {
    const saved = await api(RADIUS_API, { radiusKm: km });
    state.radiusKm = saved.radiusKm;
    renderRadius();
    log(`Radius saved: ${saved.radiusKm} km`);
  } catch (err) {
    log(`Save failed: ${err.message}`);
  }
}

async function checkEligibility() {
  const orderId = el('order-id').value.trim();
  const lat = Number(el('drop-lat').value);
  const lng = Number(el('drop-lng').value);
  if (!orderId || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    log('Enter order id and a drop-off lat/lng');
    return;
  }
  try {
    const result = await api(ELIGIBILITY_API, { orderId, dropOff: { lat, lng } });
    log(
      result.eligible
        ? `Order ${orderId} ELIGIBLE — ${result.distanceKm.toFixed(2)} km away (radius ${result.radiusKm} km)`
        : `Order ${orderId} REJECTED — ${result.distanceKm.toFixed(2)} km away, beyond ${result.radiusKm} km`,
    );
  } catch (err) {
    log(`Eligibility check failed: ${err.message}`);
  }
}

async function dispatchRider() {
  const orderId = el('order-id').value.trim();
  const riderId = el('rider-id').value.trim();
  const lat = Number(el('rider-lat').value);
  const lng = Number(el('rider-lng').value);
  if (!orderId || !riderId || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    log('Enter order id, rider id and the rider GPS lat/lng');
    return;
  }
  try {
    const result = await api(DISPATCH_API, {
      orderId,
      riderId,
      riderPosition: { lat, lng },
    });
    log(
      result.dispatched
        ? `Rider ${riderId} dispatched for ${orderId} (${result.distanceKm.toFixed(2)} km from store)`
        : `Rider ${riderId} NOT dispatched — ${result.distanceKm.toFixed(2)} km from store, outside ${state.radiusKm} km`,
    );
  } catch (err) {
    log(`Dispatch failed: ${err.message}`);
  }
}

function log(message) {
  const line = document.createElement('li');
  line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  el('log').prepend(line);
}

function connectEvents() {
  const source = new EventSource(EVENTS_URL);
  for (const event of ['delivery.radius', 'delivery.eligible', 'delivery.status']) {
    source.addEventListener(event, (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (event === 'delivery.radius') {
          state.radiusKm = data.radiusKm;
          renderRadius();
        }
        log(`${event}: ${JSON.stringify(data)}`);
      } catch { /* ignore malformed events */ }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  el('save-radius').addEventListener('click', saveRadius);
  el('check-eligibility').addEventListener('click', checkEligibility);
  el('dispatch-rider').addEventListener('click', dispatchRider);
  loadRadius();
  connectEvents();
});
