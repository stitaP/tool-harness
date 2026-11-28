// US04312: Owner menu photos + time-of-day availability screen (plain JS).
// Served from apps/console/public/owner/; talks to the console /api routes
// (session role owner enforced server-side via apps/console/auth.mjs).
//
// Reuses the tested core in src/modules/menuAvailability.ts via /api endpoints:
//   GET  /api/menu-availability            -> { items: [{ itemId, windows, photo, availableNow }] }
//   POST /api/menu-availability/photo      -> { itemId, photo }
//   DELETE /api/menu-availability/entry    -> { itemId }  (back to always available)
//
// The customer app renders photos with photoUrl() from the same module.

const state = {
  items: [],
  filter: '',
};

async function api(path, body, method) {
  const res = await fetch(path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new Error('sign in required');
  if (res.status === 403) throw new Error('owner role required');
  if (!res.ok) throw new Error(`request failed: ${res.status}`);
  return res.json();
}

/** Resolve a photo path (under apps/console/public/media/) to a URL. */
export function photoUrl(photo) {
  return new URL(photo, '/media/').pathname;
}

/** Render one menu item row with its photo preview and availability windows. */
export function itemRow(item) {
  const tr = document.createElement('tr');
  tr.dataset.itemId = item.itemId;
  const photoCell = item.photo
    ? `<img class="photo" src="${photoUrl(item.photo)}" alt="${item.itemId}" width="80">`
    : '<span class="no-photo">no photo</span>';
  const windows = (item.windows ?? [])
    .map((w) => `${w.days.join(',')} ${w.from}-${w.to}`)
    .join('<br>');
  tr.innerHTML = `
    <td>${item.itemId}</td>
    <td class="photo-cell">${photoCell}</td>
    <td class="windows">${windows || 'always'}</td>
    <td class="avail">${item.availableNow ? 'available now' : 'after hours'}</td>
    <td>
      <input type="text" class="photo-input" placeholder="media/<file>.jpg" value="${item.photo ?? ''}">
      <button class="save-photo">Save photo</button>
      <button class="clear">Always available</button>
    </td>`;
  tr.querySelector('.save-photo').addEventListener('click', async () => {
    const photo = tr.querySelector('.photo-input').value.trim();
    await api('/api/menu-availability/photo', { itemId: item.itemId, photo });
    await load();
  });
  tr.querySelector('.clear').addEventListener('click', async () => {
    await api('/api/menu-availability/entry', { itemId: item.itemId }, 'DELETE');
    await load();
  });
  return tr;
}

/** Render the photo menu into a DOM element (browser only). */
export function renderMenuPhotos(el, items = state.items) {
  if (!el) return;
  el.innerHTML = '';
  const q = state.filter.toLowerCase();
  for (const item of items) {
    if (q && !item.itemId.toLowerCase().includes(q)) continue;
    el.appendChild(itemRow(item));
  }
}

async function load() {
  const data = await api('/api/menu-availability');
  state.items = data.items ?? [];
  renderMenuPhotos(document.getElementById('items'));
  document.getElementById('count').textContent = `${state.items.length} items`;
}

document.getElementById('filter').addEventListener('input', (e) => {
  state.filter = e.target.value;
  renderMenuPhotos(document.getElementById('items'));
});

load().catch((err) => {
  document.getElementById('error').textContent = err.message;
});
