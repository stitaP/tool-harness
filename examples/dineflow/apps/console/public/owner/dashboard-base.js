/**
 * US0419: dashboard base helpers — vendored from the owner's earlier project
 * oat-and-ember-bakes (apps/console/public/app.js): the $/$$ selectors, esc(),
 * rs() rupee formatting, t2() time formatting, the KPI tile markup from
 * VIEWS.dashboard, statusBadge(), and the live-refresh-over-SSE pattern.
 * Names and data paths adapted for the DineFlow owner console. No top-level
 * DOM access, so it is safe to import under node --test.
 */

export const $ = (s, r) => (r ?? (typeof document !== 'undefined' ? document : null))?.querySelector(s);
export const $$ = (s, r) => [...((r ?? (typeof document !== 'undefined' ? document : null))?.querySelectorAll(s) ?? [])];

export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export const rs = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

export const t2 = (iso) => iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";

// KPI tile markup copied from oat-and-ember-bakes app.js VIEWS.dashboard:
// <div class="card kpi"><div class="l">label</div><div class="v">value</div><div class="s muted">sub</div></div>
export function kpi(id, label, value, sub = "", cls = "") {
  return `<div class="card kpi${cls ? " " + cls : ""}"${id ? ` id="${id}"` : ""}><div class="l">${esc(label)}</div><div class="v">${value}</div>${sub ? `<div class="s muted">${sub}</div>` : ""}</div>`;
}

// statusBadge() copied from oat-and-ember-bakes app.js, extended with the
// DineFlow table/KOT states.
export const statusBadge = (s) => ({
  occupied: '<span class="badge warn">Occupied</span>',
  free: '<span class="badge ok">Free</span>',
  billed: '<span class="badge blue">Billed</span>',
  queued: '<span class="badge warn">Queued</span>',
  cooking: '<span class="badge warn">Cooking</span>',
  ready: '<span class="badge ok">Ready</span>',
  done: '<span class="badge">Done</span>',
  "on-duty": '<span class="badge ok">On duty</span>',
  off: '<span class="badge">Off</span>',
})[s] ?? `<span class="badge">${esc(s)}</span>`;

// Live refresh over the SSE channel, copied from the oat-and-ember-bakes
// console pattern (fetch snapshot, then follow the event stream and re-render).
export function followLive(eventsUrl, onFrame) {
  if (typeof EventSource !== "function") return null;
  const es = new EventSource(eventsUrl);
  es.onmessage = (e) => {
    try { onFrame(JSON.parse(e.data)); } catch { /* ignore bad frame */ }
  };
  return es;
}
