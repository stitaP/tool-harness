// US04310: Operational stock purchase and supplier intake report screen.
// Plain browser JS (no framework) served from apps/console/public/stock/.
// Reads the intake report from the console API and renders purchase lines,
// wastage totals and grand totals. Live-updates over the SSE channel.

const state = {
  from: '',
  to: '',
  report: null,
  error: '',
};

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function defaultRange() {
  const to = new Date();
  const from = new Date(to.getTime() - 6 * 24 * 3600 * 1000);
  return { from: isoDay(from), to: isoDay(to) };
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...options,
  });
  if (res.status === 401) throw new Error('Sign in required.');
  if (res.status === 403) throw new Error('Owner role required.');
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && body.error) msg = body.error;
    } catch { /* keep default */ }
    throw new Error(msg);
  }
  return res.json();
}

async function loadReport() {
  state.error = '';
  try {
    const params = new URLSearchParams();
    if (state.from) params.set('from', state.from);
    if (state.to) params.set('to', state.to);
    state.report = await api(`/api/stock/intake-report?${params.toString()}`);
  } catch (err) {
    state.error = err.message;
    state.report = null;
  }
  render();
}

function inr(n) {
  return `₹${Number(n || 0).toFixed(2)}`;
}

function render() {
  const root = document.getElementById('intake-report');
  if (!root) return;
  const r = state.report;
  let html = '';
  if (state.error) {
    html += `<p class="error" role="alert">${escapeHtml(state.error)}</p>`;
  } else if (r) {
    const lines = (r.purchases || [])
      .map(
        (p) => `<tr>
          <td>${escapeHtml(p.at || '')}</td>
          <td>${escapeHtml(p.supplierId)}</td>
          <td>${escapeHtml(p.ingredientId)}</td>
          <td class="num">${p.qty}</td>
          <td class="num">${inr(p.costInr)}</td>
        </tr>`
      )
      .join('');
    const wastage = (r.wastage || [])
      .map(
        (w) => `<tr>
          <td>${escapeHtml(w.ingredientId)}</td>
          <td class="num">${w.qty}</td>
          <td>${escapeHtml(w.reason || '')}</td>
        </tr>`
      )
      .join('');
    html += `
      <h2>Purchase intake</h2>
      <table id="purchase-lines">
        <thead><tr><th>At</th><th>Supplier</th><th>Ingredient</th><th>Qty</th><th>Cost</th></tr></thead>
        <tbody>${lines || '<tr><td colspan="5">No purchases in range.</td></tr>'}</tbody>
      </table>
      <h2>Wastage</h2>
      <table id="wastage-lines">
        <thead><tr><th>Ingredient</th><th>Qty</th><th>Reason</th></tr></thead>
        <tbody>${wastage || '<tr><td colspan="3">No wastage in range.</td></tr>'}</tbody>
      </table>
      <dl id="totals">
        <dt>Purchase total</dt><dd id="total-purchases">${inr(r.totals && r.totals.purchasesInr)}</dd>
        <dt>Wastage total qty</dt><dd id="total-wastage-qty">${(r.totals && r.totals.wastageQty) ?? 0}</dd>
        <dt>Grand total</dt><dd id="grand-total">${inr(r.totals && r.totals.grandInr)}</dd>
      </dl>`;
  }
  root.innerHTML = html;
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function init() {
  const range = defaultRange();
  state.from = range.from;
  state.to = range.to;
  const fromEl = document.getElementById('from');
  const toEl = document.getElementById('to');
  if (fromEl) fromEl.value = state.from;
  if (toEl) toEl.value = state.to;
  const form = document.getElementById('range-form');
  if (form) {
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      state.from = fromEl ? fromEl.value : state.from;
      state.to = toEl ? toEl.value : state.to;
      loadReport();
    });
  }
  loadReport();
  // Live updates: refresh the report when stock intake events arrive.
  if (window.EventSource) {
    const es = new EventSource('/api/events');
    es.addEventListener('stock.purchase', () => loadReport());
    es.addEventListener('stock.wastage', () => loadReport());
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}

export { loadReport, render, state };
