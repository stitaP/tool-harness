/**
 * Dashboards as one static HTML page (no UI framework yet): trending demand, CRM pipeline and chatbot workflow counts.
 * Used by the end-to-end check (US0196) and viewable in a browser; the site build can link it later.
 */
import type { TrendingDashboard } from "./trending.ts";
import type { CrmDashboard } from "./crm.ts";

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function renderDashboards(t: TrendingDashboard, c: CrmDashboard, m: { captured_orders: number; paid_orders: number; pending_refunds: number; refunded_paise: number }): string {
  const rows = (cells: (string | number)[][]) => cells.map((r) => `<tr>${r.map((x) => `<td>${esc(String(x))}</td>`).join("")}</tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Oat &amp; Ember dashboards</title>
<style>body{font:15px system-ui;margin:24px;color:#2b1d12}table{border-collapse:collapse;margin:8px 0 20px}td{border:1px solid #e3d5c5;padding:4px 10px}h2{margin:18px 0 4px}</style></head><body>
<h1>Oat &amp; Ember Bakes — dashboards</h1>
<h2>Chatbot workflows</h2><table>${rows([["Captured orders", m.captured_orders], ["Paid orders", m.paid_orders], ["Refunds waiting for approval", m.pending_refunds], ["Refunded (₹)", m.refunded_paise / 100]])}</table>
<h2>Trending cookies (${esc(t.source)})</h2><table>${rows([["Rank", "Cookie", "Packs", "Orders"], ...t.demand.map((d) => [d.rank, d.name, d.packs, d.orders])])}</table>
<h2>Worldwide trends (owner-approved)</h2><table>${rows(t.worldwide.length ? t.worldwide.map((w) => [w.title, w.ourCookies.join(", ") || "—"]) : [["None approved yet"]])}</table>
<h2>Sales pipeline</h2><table>${rows(Object.entries(c.pipeline))}</table>
<h2>Follow-ups due</h2><table>${rows(c.followUpsDue.length ? c.followUpsDue.map((f) => [f.due, f.kind, f.name]) : [["None due"]])}</table>
</body></html>`;
}
