/**
 * US0419: Owner live sales dashboard screen (plain JS, no framework).
 *
 * Renders the owner view sections — live sales, tables, kitchen load per
 * cook, wait time, stock alerts, staff, menu/prices, reports, day close,
 * settings, accounts, roles — and refreshes them live over the SSE channel
 * (/api/owner/dashboard/events).
 *
 * REUSE FIRST: all shared helpers (esc, rs, kpi tile markup, statusBadge,
 * followLive SSE pattern) are imported from ./dashboard-base.js, vendored
 * from the owner's earlier project oat-and-ember-bakes apps/console/public/app.js.
 * The group-by-sum aggregation used for by-channel / by-payment sales is
 * imported from src/modules/salesTargets.ts (leaderboard pattern), vendored
 * from oat-and-ember-bakes src/modules/salesTargets.ts.
 *
 * Works both in the browser (document/EventSource) and under node --test
 * (applySnapshot/renderAll are pure and take the root element as a param).
 */
import { esc, rs, kpi, statusBadge, followLive } from './dashboard-base.js';
import { leaderboard } from '../../../../src/modules/salesTargets.ts';

export const SECTIONS = [
  'sales', 'tables', 'kitchen', 'wait', 'stock', 'staff',
  'menu', 'reports', 'dayClose', 'settings', 'accounts', 'roles',
];

/** Latest dashboard snapshot (set by applySnapshot / SSE refresh). */
let snapshot = null;

export function applySnapshot(state) {
  snapshot = state;
  return snapshot;
}

export function getSnapshot() {
  return snapshot;
}

// Group-by-sum aggregation reused from the vendored salesTargets.ts
// leaderboard(): fold rows into a Map keyed by `key`, summing `amount`,
// then sort descending by total exactly like leaderboard() sorts by salesInr.
export function groupSum(rows, key, amount) {
  return leaderboard(
    (rows ?? []).map((r) => ({ staff: r[key], date: '2026-01-01', amountInr: Number(r[amount]) || 0 })),
    '2026-01',
  ).map(({ staff, salesInr }) => ({ key: staff, total: salesInr }));
}

function sectionEl(root, name) {
  return root.querySelector(`[data-section="${name}"]`);
}

function renderSales(el, s) {
  const sales = s.sales ?? {};
  // byChannel / byPayment rendered leaderboard-style (sorted desc, rs() amounts).
  const channels = groupSum(
    Object.entries(sales.byChannel ?? {}).map(([k, v]) => ({ k, v })), 'k', 'v',
  ).map(({ key, total }) => `${esc(key)}: ${rs(total)}`).join(', ');
  const payments = groupSum(
    Object.entries(sales.byPayment ?? {}).map(([k, v]) => ({ k, v })), 'k', 'v',
  ).map(({ key, total }) => `${esc(key)}: ${rs(total)}`).join(', ');
  el.innerHTML = `
    <h2>Live sales</h2>
    <div class="grid g4">
      ${kpi('kpiSalesTotal', 'Live sales total', rs(sales.totalInr ?? 0), `${esc(sales.orders ?? 0)} orders`, 'sales-total')}
      ${kpi('kpiOrders', 'Orders', esc(sales.orders ?? 0), 'today')}
    </div>
    <div>By channel: ${channels || '—'}</div>
    <div>By payment: ${payments || '—'}</div>`;
}

function renderTables(el, s) {
  const rows = (s.tables ?? []).map((t) =>
    `<li class="table-${esc(t.id)}" data-table="${esc(t.id)}">${esc(t.id)} — ${statusBadge(t.state)}${t.channel ? ` (${esc(t.channel)})` : ''}</li>`).join('');
  el.innerHTML = `<h2>Tables</h2><ul>${rows || '<li>No tables</li>'}</ul>`;
}

function renderKitchen(el, s) {
  const rows = (s.kitchen ?? []).map((k) =>
    `<li class="cook-${esc(k.cook)}" data-cook="${esc(k.cook)}">${esc(k.cook)} — load ${esc(k.load)} (${(k.kots ?? []).map(esc).join(', ') || 'none'})</li>`).join('');
  el.innerHTML = `<h2>Kitchen load per cook</h2><ul>${rows || '<li>No open KOTs</li>'}</ul>`;
}

function renderWait(el, s) {
  el.innerHTML = `<h2>Wait time</h2><div class="wait-minutes">${esc(s.waitMinutes ?? 0)} min (oldest open KOT)</div>`;
}

function renderStock(el, s) {
  const rows = (s.stockAlerts ?? []).map((a) =>
    `<li class="stock-${esc(a.sku)}" data-sku="${esc(a.sku)}">${esc(a.name ?? a.sku)} — ${esc(a.left)} left (threshold ${esc(a.threshold)})</li>`).join('');
  el.innerHTML = `<h2>Stock alerts</h2><ul>${rows || '<li>All stock above threshold</li>'}</ul>`;
}

function renderStaff(el, s) {
  const rows = (s.staff ?? []).map((p) =>
    `<li class="staff-${esc(p.name)}">${esc(p.name)} — ${esc(p.role)} ${statusBadge(p.status)}</li>`).join('');
  el.innerHTML = `<h2>Staff</h2><ul>${rows || '<li>No staff on record</li>'}</ul>`;
}

function renderMenu(el, s) {
  const rows = (s.menu ?? []).map((m) =>
    `<li class="menu-${esc(m.id)}" data-menu="${esc(m.id)}">${esc(m.name ?? m.id)} — ${rs(m.priceInr ?? m.price ?? 0)} ${m.available === false ? '(unavailable)' : ''}</li>`).join('');
  el.innerHTML = `<h2>Menu &amp; prices</h2><ul>${rows || '<li>Menu empty</li>'}</ul>`;
}

function renderReports(el, s) {
  const rows = (s.reports ?? []).map((r) =>
    `<li class="report-${esc(r.id)}"><a href="/owner/reports/${esc(r.id)}">${esc(r.title)}</a></li>`).join('');
  el.innerHTML = `<h2>Reports</h2><ul>${rows || '<li>No reports yet</li>'}</ul>`;
}

function renderDayClose(el, s) {
  const dc = s.dayClose ?? {};
  el.innerHTML = `<h2>Day close</h2>
    <div class="day-close" data-testid="day-close">${dc.closed ? `Closed for ${esc(dc.date ?? '')}` : 'Day is open'}</div>
    <a href="/owner/day-close">Open day close</a>`;
}

function renderSettings(el, s) {
  const st = s.settings ?? {};
  el.innerHTML = `<h2>Settings</h2><div class="settings-name">${esc(st.name ?? '—')}</div><a href="/owner/settings">Open settings</a>`;
}

function renderAccounts(el, s) {
  const rows = (s.accounts ?? []).map((a) =>
    `<li class="account-${esc(a.login)}">${esc(a.login)} — ${esc(a.role)}</li>`).join('');
  el.innerHTML = `<h2>Accounts</h2><ul>${rows || '<li>No accounts</li>'}</ul>`;
}

function renderRoles(el, s) {
  const rows = (s.roles ?? []).map((r) => `<li class="role-${esc(r)}">${esc(r)}</li>`).join('');
  el.innerHTML = `<h2>Roles</h2><ul>${rows || '<li>No roles</li>'}</ul>`;
}

const RENDERERS = {
  sales: renderSales, tables: renderTables, kitchen: renderKitchen, wait: renderWait,
  stock: renderStock, staff: renderStaff, menu: renderMenu, reports: renderReports,
  dayClose: renderDayClose, settings: renderSettings, accounts: renderAccounts, roles: renderRoles,
};

/** Render every dashboard section into its [data-section] element. */
export function renderAll(root, state) {
  const s = state ?? snapshot ?? {};
  for (const name of SECTIONS) {
    const el = sectionEl(root, name);
    if (el) RENDERERS[name](el, s);
  }
  return s;
}

/** Browser entry point: fetch a snapshot, then follow the SSE live channel. */
export function start(root, { eventsUrl = '/api/owner/dashboard/events', snapshotUrl = '/api/owner/dashboard' } = {}) {
  if (typeof fetch === 'function') {
    fetch(snapshotUrl).then((r) => r.json()).then((j) => {
      if (j && j.state) { applySnapshot(j.state); renderAll(root); }
    }).catch(() => {});
  }
  // Live refresh over SSE, using the vendored followLive() helper.
  followLive(eventsUrl, (frame) => { applySnapshot(frame); renderAll(root); });
  return root;
}

// Auto-start in a real browser document.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const root = document.querySelector('[data-dashboard]') ?? document.body;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => start(root));
  } else {
    start(root);
  }
}
