/**
 * Payment screenshots: what the OCR read is a customer's claim, never proof. A claim is checked against the order
 * (amount, a "success" screen, a 12-digit UTR nobody else used) and then waits for finance - or is confirmed by itself
 * when Paytm's status check or the bank statement shows the same payment.
 */
export interface OcrResult { utr: string | null; amount: number | null; status: string; payee_vpa?: string | null; lines?: string[] }
export interface Claim {
  id: string; order_id: string; at: string; utr: string | null; amount: number | null; screen_status: string; image: string;
  problems: string[]; state: "to_verify" | "confirmed" | "rejected"; decided_by?: string; decided_at?: string; note?: string; how?: string;
}

export function checkClaim(r: OcrResult, order: { total: number; order_id: string }, usedUtrs: Set<string>, expectedVpa?: string): string[] {
  const p: string[] = [];
  if (!r.utr) p.push("no 12-digit UTR found on the screenshot");
  else if (!/^\d{12}$/.test(r.utr)) p.push("the UTR is not 12 digits");
  else if (usedUtrs.has(r.utr)) p.push(`UTR ${r.utr} is already attached to another payment`);
  if (r.amount === null) p.push("no amount found on the screenshot");
  else if (Math.abs(r.amount - order.total) > 0.5) p.push(`the screenshot shows ₹${r.amount}, the order is ₹${order.total}`);
  if (r.status === "failed") p.push("the screenshot shows a failed payment");
  else if (r.status === "pending") p.push("the screenshot shows a pending payment");
  else if (r.status !== "success") p.push("the screenshot does not say the payment succeeded");
  if (expectedVpa && r.payee_vpa && r.payee_vpa.toLowerCase() !== expectedVpa.toLowerCase()) p.push(`paid to ${r.payee_vpa}, not to our UPI ID`);
  return p;
}

export class ClaimDesk {
  claims: Claim[] = []; seq = 0;
  add(orderId: string, r: OcrResult, image: string, problems: string[], at = new Date()): Claim {
    const c: Claim = { id: `SC-${String(++this.seq).padStart(4, "0")}`, order_id: orderId, at: at.toISOString(), utr: r.utr, amount: r.amount, screen_status: r.status, image, problems, state: "to_verify" };
    this.claims.unshift(c); return c;
  }
  get(id: string): Claim { const c = this.claims.find((x) => x.id === id); if (!c) throw new Error(`no claim ${id}`); return c; }
  decide(id: string, state: "confirmed" | "rejected", by: string, note = "", how = "finance", at = new Date()): Claim {
    const c = this.get(id);
    if (c.state !== "to_verify") throw new Error(`${id} is already ${c.state}`);
    if (state === "confirmed" && !c.utr) throw new Error("a claim without a UTR cannot be confirmed; ask the customer for a clearer screenshot");
    if (state === "rejected" && !note.trim()) throw new Error("a rejection needs a note for the customer");
    Object.assign(c, { state, decided_by: by, decided_at: at.toISOString(), note, how }); return c;
  }
  open(): Claim[] { return this.claims.filter((c) => c.state === "to_verify"); }
  forOrder(orderId: string): Claim[] { return this.claims.filter((c) => c.order_id === orderId); }
}
