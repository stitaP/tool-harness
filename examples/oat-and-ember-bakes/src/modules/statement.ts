/**
 * US0176: match UPI payments from the company's bank statement to orders.
 *
 * Banks export statements as CSV with different column names (HDFC "Narration" / "Deposit Amt.", SBI "Description" /
 * "Credit", ICICI "Transaction Remarks" / "Deposit Amount (INR)", Axis "Particulars" / "Cr Amount" …). This reads any of
 * them, keeps the credits, finds the UPI reference (UTR, 12 digits) and an order reference (CC-00042-7, also when the bank
 * squeezes it to CC000427) in the narration, and matches:
 *   1. by order reference (with the right amount)                       → paid
 *   2. otherwise by amount, if exactly one pending order has that amount → probable: the owner confirms
 *   3. anything else                                                    → listed as unmatched
 * One bank credit pays one order; credits outside the order's time window are not matched by amount.
 */
import { refValid, type UpiDirectProvider, type UpiPayment } from "./upi.ts";

export interface StatementRow { date: string; narration: string; credit_paise: number; utr?: string; refs: string[]; raw: string[] }

const ALIASES: Record<"date" | "narration" | "credit" | "ref", RegExp> = {
  date: /^(txn |transaction |value )?(date|dt\.?)$|^tran date$|^date$/i,
  narration: /narration|description|particulars|remarks|details/i,
  credit: /^(deposit|credit|cr)( amt\.?| amount)?\s*(\(\s*inr\s*\))?$|^deposits?$|^credit amount$|^cr amount$/i,
  ref: /chq|ref(erence)?( no\.?)?|utr/i,
};

/** Split one CSV line, honouring quotes. */
export function csvLine(line: string): string[] {
  const out: string[] = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Indian statement dates (22/11/26, 22/11/2026, 22-11-2026, 22 Nov 2026, 2026-11-22) to YYYY-MM-DD. */
export function parseDate(s: string): string | undefined {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(t);
  if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]+(\d{2,4})$/.exec(t);
  if (m && MONTHS[m[2].toLowerCase()]) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return `${y}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return undefined;
}

/** "1,234.50" or "₹ 440.00" → paise. */
export function parseAmount(s: string): number { const v = Number(String(s).replace(/[₹,\s]|INR|Cr/gi, "")); return Number.isFinite(v) ? Math.round(v * 100) : 0; }

/** Order references in a narration, normalised to CC-00042-7 (only ones whose check digit is right). */
export function refsIn(text: string, prefix: string): string[] {
  const out = new Set<string>();
  for (const m of text.toUpperCase().matchAll(new RegExp(`${prefix}[-\\s]?(\\d{5})[-\\s]?(\\d)`, "g"))) {
    const ref = `${prefix}-${m[1]}-${m[2]}`;
    if (refValid(ref)) out.add(ref);
  }
  return [...out];
}

/** Read a bank statement CSV: finds the header row, keeps credit rows. */
export function parseStatement(csv: string, prefix = "CC"): StatementRow[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const hi = lines.findIndex((l) => { const c = csvLine(l); return c.some((x) => ALIASES.date.test(x)) && c.some((x) => ALIASES.narration.test(x)) && c.some((x) => ALIASES.credit.test(x)); });
  if (hi < 0) throw new Error("no header row with a date, a narration and a credit column was found");
  const head = csvLine(lines[hi]);
  const col = (k: keyof typeof ALIASES) => head.findIndex((h) => ALIASES[k].test(h));
  const [di, ni, ci, ri] = [col("date"), col("narration"), col("credit"), col("ref")];
  const rows: StatementRow[] = [];
  for (const l of lines.slice(hi + 1)) {
    const c = csvLine(l);
    const date = parseDate(c[di] ?? ""), credit = parseAmount(c[ci] ?? "");
    if (!date || credit <= 0) continue;   // debits, totals, footers
    const narration = c[ni] ?? "";
    const utr = /\b(\d{12})\b/.exec(`${narration} ${ri >= 0 ? c[ri] : ""}`)?.[1];
    rows.push({ date, narration, credit_paise: credit, ...(utr ? { utr } : {}), refs: refsIn(narration, prefix), raw: c });
  }
  return rows;
}

export interface MatchResult {
  paid: { payment: UpiPayment; row: StatementRow }[];
  probable: { payment: UpiPayment; row: StatementRow; why: string }[];
  unmatched: { row: StatementRow; why: string }[];
  stillPending: UpiPayment[];
}

/** Match statement credits to pending payments; exact matches are marked paid, probable ones wait for the owner. */
export function reconcile(provider: UpiDirectProvider, rows: readonly StatementRow[]): MatchResult {
  const res: MatchResult = { paid: [], probable: [], unmatched: [], stillPending: [] };
  const used = new Set<StatementRow>();
  const windowMs = provider.cfg.amount_match_window_hours * 3_600_000;
  for (const row of rows) {
    const utr = row.utr ?? `NOUTR-${row.date}-${row.credit_paise}-${row.narration.slice(0, 20)}`;
    const ref = row.refs.find((r) => provider.byReference(r)?.status === "created");
    if (ref) {
      const p = provider.byReference(ref)!;
      if (p.amount_paise !== row.credit_paise) { res.unmatched.push({ row, why: `reference ${ref} found but ₹${row.credit_paise / 100} received for ₹${p.amount_paise / 100}` }); used.add(row); continue; }
      try { res.paid.push({ payment: provider.markPaid(p.id, utr, "statement", row.credit_paise), row }); }
      catch (e) { res.unmatched.push({ row, why: (e as Error).message }); }
      used.add(row);
    }
  }
  for (const row of rows) {
    if (used.has(row)) continue;
    const day = new Date(`${row.date}T23:59:59Z`).getTime();
    const same = provider.pending().filter((p) => p.amount_paise === row.credit_paise && day - new Date(p.created_at).getTime() <= windowMs && day >= new Date(p.created_at).getTime() - 86_400_000);
    if (same.length === 1) res.probable.push({ payment: same[0], row, why: "same amount, no order reference in the bank note — confirm before marking paid" });
    else res.unmatched.push({ row, why: same.length > 1 ? `${same.length} pending orders have this amount` : "no pending order with this reference or amount" });
  }
  res.stillPending = provider.pending();
  return res;
}
