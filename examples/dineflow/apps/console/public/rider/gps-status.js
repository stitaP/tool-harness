// US0447: Rider app GPS status screen — Traccar server connection state,
// device location permission, and live location updates during active
// delivery. Location updates are sent through the Traccar server
// (harness/packs/fleet-traccar) and emitted as `delivery.position` /
// `rider.location` SSE events so customer delivery tracking stays live.

const gpsState = {
  riderId: localStorage.getItem('riderId') || '',
  connection: 'disconnected',
  gpsPermission: 'prompt',
  delivering: false,
  live: false,
  lastFixAgeMs: null,
  sending: false,
};

function el(id) {
  return document.getElementById(id);
}

function fmtAge(ms) {
  if (ms === null || ms === undefined) return 'no fix yet';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ${s % 60}s ago`;
}

function render() {
  const badge = el('connection');
  if (badge) {
    badge.textContent = gpsState.connection === 'connected' ? 'Connected' : 'Disconnected';
    badge.className = `badge ${gpsState.connection}`;
  }
  const perm = el('gps-permission');
  if (perm) {
    perm.textContent =
      gpsState.gpsPermission === 'granted'
        ? 'Location enabled'
        : gpsState.gpsPermission === 'denied'
          ? 'Location blocked'
          : 'Location permission needed';
    perm.className = `badge ${gpsState.gpsPermission}`;
  }
  const live = el('live');
  if (live) {
    live.textContent = gpsState.live ? 'Live' : 'Stale';
    live.className = `badge ${gpsState.live ? 'live' : 'stale'}`;
  }
  const fix = el('last-fix');
  if (fix) fix.textContent = `Last fix: ${fmtAge(gpsState.lastFixAgeMs)}`;
  const del = el('delivering');
  if (del) del.textContent = gpsState.delivering ? 'On active delivery' : 'No active delivery';
  const btn = el('send-location');
  if (btn) btn.disabled = !(gpsState.connection === 'connected' && gpsState.delivering && !gpsState.sending);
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
  if (!gpsState.riderId) return;
  try {
    const s = await api(`/api/rider/${encodeURIComponent(gpsState.riderId)}/gps-status`);
    gpsState.connection = s.connection;
    gpsState.gpsPermission = s.gpsPermission;
    gpsState.delivering = s.delivering;
    gpsState.live = s.live;
    gpsState.lastFixAgeMs = s.lastFixAgeMs;
    render();
  } catch (err) {
    gpsState.connection = 'disconnected';
    el('status').textContent = String(err);
    render();
  }
}

async function enableLocation() {
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const p = await navigator.permissions.query({ name: 'geolocation' });
      gpsState.gpsPermission = p.state === 'granted' ? 'granted' : p.state === 'denied' ? 'denied' : 'prompt';
    }
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        () => {
          gpsState.gpsPermission = 'granted';
          render();
        },
        () => {
          gpsState.gpsPermission = 'denied';
          render();
        },
      );
    }
  } catch {
    gpsState.gpsPermission = 'prompt';
  }
  render();
}

async function sendLocation() {
  if (!gpsState.riderId) return;
  gpsState.sending = true;
  render();
  try {
    await new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('no geolocation on this device'));
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            await api(`/api/rider/${encodeURIComponent(gpsState.riderId)}/location`, {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              speedKmh: (pos.coords.speed ?? 0) * 3.6,
            });
            resolve();
          } catch (err) {
            reject(err);
          }
        },
        reject,
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
    el('status').textContent = 'Location sent to Traccar';
  } catch (err) {
    el('status').textContent = String(err);
  }
  gpsState.sending = false;
  await refresh();
}

function connectSSE() {
  const source = new EventSource('/events');
  source.addEventListener('rider.location', (ev) => {
    const p = JSON.parse(ev.data);
    if (p.riderId !== gpsState.riderId) return;
    gpsState.live = true;
    gpsState.lastFixAgeMs = 0;
    render();
  });
  source.addEventListener('delivery.position', () => refresh());
  source.addEventListener('delivery.status', () => refresh());
}

document.addEventListener('DOMContentLoaded', () => {
  el('login').addEventListener('submit', (ev) => {
    ev.preventDefault();
    gpsState.riderId = el('riderId').value.trim();
    localStorage.setItem('riderId', gpsState.riderId);
    el('login').hidden = true;
    el('board').hidden = false;
    refresh();
  });
  el('enable-location').addEventListener('click', enableLocation);
  el('send-location').addEventListener('click', sendLocation);
  if (gpsState.riderId) {
    el('riderId').value = gpsState.riderId;
    el('login').hidden = true;
    el('board').hidden = false;
    refresh();
  }
  connectSSE();
});
