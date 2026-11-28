// US0436: Owner menu pricing screen (INR + 5% restaurant service GST).
// Plain browser JS served from apps/console/public/owner/; talks to the
// console /api routes (session role owner/manager enforced server-side).
//
// Reuses the tested core in src/modules/menuPricing.ts via /api endpoints:
//   GET  /api/menu-pricing            -> items with priceView + variants + add-ons
//   POST /api/menu-pricing/price      -> { itemId, priceInr }
//   POST /api/menu-pricing/variant    -> { variantId, priceInr }
//   POST /api/menu-pricing/addon      -> { addOnId, priceInr }
//   GET  /api/menu-pricing/gst        -> { percent: 5, hsnSac, isPlaceholder }

const state = {
  items: [],
  gst: { percent: 5 },
  filter: '',
};

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new Error('sign in required');
  if (res.status === 403) throw new Error('owner or manager role required');
  if (!res.ok) throw new Error(`request failed: ${res.status}`);
  return res.json();
}

function inr(n) {
  return `₹${Number(n).toFixed(2)}`;
}

function row(item) {
  const tr = document.createElement('tr');
  tr.dataset.itemId = item.id;
  const gst = item.gstInr;
  tr.innerHTML = `
    <td>${item.name}</td>
    <td>${item.stationId ?? ''}</td>
    <td><input type="number" min="0" step="0.01" class="price" value="${item.priceInr}"></td>
    <td class="net">${inr(item.netInr)}</td>
    <td class="gst">${inr(gst)}</td>
    <td class="variants"></td>
    <td><button class="save">Save</button></td>`;
  const variantsTd = tr.querySelector('.variants');
  for (const v of item.variants ?? []) {
    const span = document.createElement('span');
    span.className = 'variant';
    span.innerHTML = `${v.name} <input type="number" min="0" step="0.01" data-variant-id="${v.id}" value="${v.priceInr}">`;
    variantsTd.appendChild(span);
  }
  tr.querySelector('.save').addEventListener('click', async () => {
    const priceInr = Number(tr.querySelector('.price').value);
    await api('/api/menu-pricing/price', { itemId: item.id, priceInr });
    for (const input of variantsTd.querySelectorAll('input')) {
      await api('/api/menu-pricing/variant', {
        variantId: input.dataset.variantId,
        priceInr: Number(input.value),
      });
    }
    await load();
  });
  return tr;
}

async function load() {
  const [data, gst] = await Promise.all([
    api('/api/menu-pricing'),
    api('/api/menu-pricing/gst'),
  ]);
  state.items = data.items ?? [];
  state.gst = gst;
  document.getElementById('gst-rate').textContent =
    `Restaurant service GST: ${gst.percent}% (CGST ${gst.percent / 2}% + SGST ${gst.percent / 2}%)`;
  const hsn = document.getElementById('hsn-sac');
  hsn.textContent = gst.isPlaceholder
    ? `HSN/SAC: ${gst.hsnSac} (owner to supply the real code)`
    : `HSN/SAC: ${gst.hsnSac}`;
  const tbody = document.getElementById('items');
  tbody.innerHTML = '';
  const q = state.filter.toLowerCase();
  for (const item of state.items) {
    if (q && !item.name.toLowerCase().includes(q)) continue;
    tbody.appendChild(row(item));
  }
  document.getElementById('count').textContent = `${state.items.length} items`;
}

document.getElementById('filter').addEventListener('input', (e) => {
  state.filter = e.target.value;
  load();
});

load().catch((err) => {
  document.getElementById('error').textContent = err.message;
});
