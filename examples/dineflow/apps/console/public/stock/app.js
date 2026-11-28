// US0437: Store keeper phone stock app (epic MF043 / E4).
// Plain browser JS (no framework). Talks to /api/stock/* routes which call
// src/modules/stock.ts (US0433: receive, lowStock, countStock) plus the
// wastage() and createPurchaseRequest() exports added for this card.
// Live updates over the SSE channel.

const $ = (id) => document.getElementById(id);

function msg(text, ok = true) {
  const el = $('msg');
  el.textContent = text;
  el.className = ok ? 'ok' : 'err';
}

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function get(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function num(id) {
  const v = Number($(id).value);
  if (!Number.isFinite(v) || v < 0) throw new Error('Enter a valid quantity');
  return v;
}

function bindForm(formId, url, build) {
  $(formId).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await post(url, build());
      msg(r.message || 'Saved');
      refreshLow();
    } catch (e) { msg(e.message, false); }
  });
}

// 1+2. Purchase receipt capture.
bindForm('form-receive', '/api/stock/receive', () => ({
  ingredientId: $('p-item').value.trim(),
  qty: num('p-qty'),
}));

// 3. Daily stock count.
bindForm('form-count', '/api/stock/count', () => ({
  ingredientId: $('c-item').value.trim(),
  qty: num('c-qty'),
}));

// 4. Wastage logging.
bindForm('form-waste', '/api/stock/wastage', () => ({
  ingredientId: $('w-item').value.trim(),
  qty: num('w-qty'),
  reason: $('w-reason').value,
}));

// 6. Purchase request creation.
bindForm('form-pr', '/api/stock/request', () => ({
  ingredientId: $('r-item').value.trim(),
  qty: num('r-qty'),
}));

// 5. Low-stock list.
async function refreshLow() {
  try {
    const data = await get('/api/stock/low');
    const ul = $('low-list');
    ul.innerHTML = '';
    const low = data.low || [];
    for (const id of low) {
      const li = document.createElement('li');
      li.className = 'low';
      li.textContent = `${id} is low on stock`;
      ul.appendChild(li);
    }
    if (low.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No low-stock items';
      ul.appendChild(li);
    }
  } catch (e) { msg(e.message, false); }
}
$('low-refresh').addEventListener('click', refreshLow);

// Live updates over the SSE channel: refresh the low-stock list on stock events.
if (typeof EventSource !== 'undefined') {
  const es = new EventSource('/api/events');
  es.addEventListener('stock.low', refreshLow);
  es.addEventListener('stock.updated', refreshLow);
}

refreshLow();
