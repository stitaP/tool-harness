// US0439: Owner live wait time report screen (plain JS, no framework).
// Subscribes to the SSE channel and renders active order wait times, kitchen
// station readiness and wait-time accuracy. Reuses the snapshot helpers from
// the owner live-sales screen (US0419) instead of rewriting them.

import { applySnapshot, getSnapshot, groupSum } from './live-sales.js';

export const WAIT_REPORT_EVENT = 'report.waitTime';
export const WAIT_UPDATED_EVENT = 'wait.updated';

const state = {
  report: null,
  lastWaitUpdated: null,
};

/** Apply a waitTimeReport payload to the screen state. Returns the snapshot. */
export function applyWaitReport(report) {
  state.report = report;
  return getSnapshot();
}

/** Record the latest wait.updated event (drives the "updates on status change" row). */
export function applyWaitUpdated(payload) {
  state.lastWaitUpdated = payload;
  return payload;
}

/** Current report snapshot (null before the first SSE frame). */
export function currentReport() {
  return state.report;
}

/** Latest wait.updated payload seen on the channel. */
export function lastWaitUpdated() {
  return state.lastWaitUpdated;
}

/** Aggregate wait minutes per table for the summary strip. */
export function waitByTable(report = state.report) {
  if (!report) return {};
  return groupSum(report.activeOrders, (o) => o.table || '—', (o) => o.waitMinutes);
}

/** Count of stations currently ready. */
export function readyStationCount(report = state.report) {
  if (!report) return 0;
  return report.stations.filter((s) => s.ready).length;
}

/** Render the report into a DOM element (browser only). */
export function renderWaitReport(el, report = state.report) {
  if (!el) return;
  if (!report) {
    el.textContent = 'Waiting for live data…';
    return;
  }
  const rows = report.activeOrders
    .map(
      (o) =>
        `<tr><td>${o.orderId}</td><td>${o.table}</td><td>${o.dishCount}</td>` +
        `<td>${o.waitMinutes} min</td><td>${o.status}</td></tr>`,
    )
    .join('');
  const stations = report.stations
    .map(
      (s) =>
        `<tr><td>${s.name}</td><td>${s.queued}</td><td>${s.cooking}</td>` +
        `<td>${s.loadMinutes} min</td><td>${s.ready ? 'ready' : 'busy'}</td></tr>`,
    )
    .join('');
  const acc = report.waitAccuracy.accuracyPct === null ? '—' : `${report.waitAccuracy.accuracyPct}%`;
  el.innerHTML = `
    <h2>Live wait time report</h2>
    <p>${report.activeOrderCount} active order(s) · ${readyStationCount(report)}/${report.stations.length} stations ready · accuracy ${acc}</p>
    <table><thead><tr><th>Order</th><th>Table</th><th>Dishes</th><th>Wait</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
    <table><thead><tr><th>Station</th><th>Queued</th><th>Cooking</th><th>Load</th><th>Ready</th></tr></thead><tbody>${stations}</tbody></table>`;
}

/** Wire the screen to an EventSource; returns the source for cleanup. */
export function connectWaitReport(source, el) {
  source.addEventListener(WAIT_REPORT_EVENT, (ev) => {
    applyWaitReport(JSON.parse(ev.data));
    renderWaitReport(el);
  });
  source.addEventListener(WAIT_UPDATED_EVENT, (ev) => {
    applyWaitUpdated(JSON.parse(ev.data));
  });
  return source;
}

// Re-export the shared snapshot helpers so this screen is a drop-in sibling of live-sales.
export { applySnapshot, getSnapshot, groupSum };
