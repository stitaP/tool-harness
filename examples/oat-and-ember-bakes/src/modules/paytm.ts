/**
 * Paytm Dynamic QR: one QR per order, and Paytm's own word on whether it was paid.
 *
 * - createQr(): POST {host}/paymentservices/qr/create  (body: mid, orderId, amount "860.00", businessType UPI_QR_CODE, posId)
 * - status():   POST {host}/v3/order/status            (body: mid, orderId) -> TXN_SUCCESS / TXN_FAILURE / PENDING / NO_RECORD_FOUND
 * - verifyCallback(): the S2S callback Paytm sends once when a payment ends (key-value pairs with CHECKSUMHASH)
 * Every request is signed with Paytm's official checksum library (npm "paytmchecksum") and the merchant key.
 *
 * Dynamic QR is enabled by Paytm for approved merchants only. The merchant key never goes into a file in the repo:
 * PAYTM_MID, PAYTM_MERCHANT_KEY (env), PAYTM_ENV staging|production, PAYTM_HOST (override), PAYTM_POS_ID.
 * Paytm asks for status polls at 15, 25, 30, 35, 40, 45, 50 and 55 s after the QR is shown (at most 8 a minute).
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PaytmChecksum = require("paytmchecksum");

export interface PaytmConfig { mid: string; key: string; host: string; posId: string; displayName?: string }
export type PayState = "paid" | "failed" | "pending" | "not_found" | "error";
export interface PaytmStatus {
  state: PayState; orderId: string; txnId?: string; bankTxnId?: string; amountInr?: number; paymentMode?: string; txnDate?: string;
  code?: string; message?: string; amountOk?: boolean;
}

export const HOSTS = { staging: "https://securegw-stage.paytmpayments.in", production: "https://securegw.paytmpayments.in" } as const;
/** Seconds after showing the QR at which to ask Paytm (its documented schedule, 8 queries in the first minute). */
export const POLL_AT_S = [15, 25, 30, 35, 40, 45, 50, 55];

export function paytmConfigFromEnv(env: Record<string, string | undefined> = process.env): PaytmConfig | null {
  const mid = env.PAYTM_MID?.trim(), key = env.PAYTM_MERCHANT_KEY?.trim();
  if (!mid || !key) return null;
  if (![16, 32].includes(key.length)) throw new Error("PAYTM_MERCHANT_KEY must be the 16- or 32-character merchant key from the Paytm dashboard");
  const host = env.PAYTM_HOST?.trim() || (env.PAYTM_ENV === "production" ? HOSTS.production : HOSTS.staging);
  return { mid, key, host: host.replace(/\/$/, ""), posId: env.PAYTM_POS_ID?.trim() || "WEB_001", displayName: env.PAYTM_DISPLAY_NAME?.trim() || undefined };
}

const amountStr = (inr: number): string => {
  if (!(inr > 0) || !Number.isFinite(inr)) throw new Error("amount must be more than 0");
  return (Math.round(inr * 100) / 100).toFixed(2);
};

export class Paytm {
  cfg: PaytmConfig;
  fetchImpl: typeof fetch;
  constructor(cfg: PaytmConfig, fetchImpl: typeof fetch = fetch) { this.cfg = cfg; this.fetchImpl = fetchImpl; }

  private async call(path: string, body: Record<string, unknown>, head: Record<string, unknown> = {}): Promise<any> {
    const bodyStr = JSON.stringify(body);
    const signature = await PaytmChecksum.generateSignature(bodyStr, this.cfg.key);
    // the body is sent exactly as it was signed
    const payload = `{"body":${bodyStr},"head":${JSON.stringify({ ...head, signature })}}`;
    const r = await this.fetchImpl(this.cfg.host + path, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Paytm ${path}: HTTP ${r.status}`);
    return r.json();
  }

  /** A dynamic QR for one order. Paytm refuses a repeated orderId (QR_1033), so a retry needs a new order id suffix. */
  async createQr(orderId: string, amountInr: number, opts: { expiryMinutes?: number; phone?: string } = {}): Promise<{ qrData: string; image?: string; qrCodeId?: string }> {
    const body: Record<string, unknown> = { mid: this.cfg.mid, orderId, amount: amountStr(amountInr), businessType: "UPI_QR_CODE", posId: this.cfg.posId };
    if (this.cfg.displayName) body.displayName = this.cfg.displayName.slice(0, 50);
    if (opts.phone) body.contactPhoneNo = opts.phone;
    if (opts.expiryMinutes && opts.expiryMinutes > 10) {   // longer than Paytm's 10-minute default needs Paytm to enable it
      const t = new Date(Date.now() + opts.expiryMinutes * 60_000 + 5.5 * 3600_000).toISOString().replace("T", " ").slice(0, 19);
      body.expiryDate = t;
    }
    const res = await this.call("/paymentservices/qr/create", body, { clientId: "C11", version: "v1" });
    const ri = res?.body?.resultInfo ?? {};
    if (ri.resultStatus !== "SUCCESS" || !res.body.qrData) throw new Error(`Paytm could not create the QR: ${ri.resultCode ?? "?"} ${ri.resultMsg ?? ""}`.trim());
    return { qrData: res.body.qrData, image: res.body.image, qrCodeId: res.body.qrCodeId };
  }

  /** Paytm's answer for an order. A success whose amount differs from what we asked for is NOT treated as paid. */
  async status(orderId: string, expectedInr?: number): Promise<PaytmStatus> {
    let res: any;
    try { res = await this.call("/v3/order/status", { mid: this.cfg.mid, orderId }); }
    catch (e) { return { state: "error", orderId, message: (e as Error).message }; }
    const b = res?.body ?? {}, ri = b.resultInfo ?? {};
    const st = String(ri.resultStatus ?? "");
    const amountInr = b.txnAmount !== undefined ? Number(b.txnAmount) : undefined;
    const amountOk = expectedInr === undefined || amountInr === undefined ? undefined : Math.abs(amountInr - expectedInr) < 0.005;
    const state: PayState = st === "TXN_SUCCESS" ? (amountOk === false ? "error" : "paid") : st === "TXN_FAILURE" ? "failed" : st === "PENDING" ? "pending" : st === "NO_RECORD_FOUND" ? "not_found" : "error";
    return { state, orderId, txnId: b.txnId, bankTxnId: b.bankTxnId || b.utr || b.rrnCode, amountInr, paymentMode: b.paymentMode, txnDate: b.txnDate,
      code: ri.resultCode, message: amountOk === false ? `paid amount ₹${amountInr} differs from the order total ₹${expectedInr}` : ri.resultMsg, amountOk };
  }

  /** The S2S callback: true only when CHECKSUMHASH matches the other fields under our merchant key. */
  verifyCallback(params: Record<string, string>): boolean {
    const { CHECKSUMHASH, ...rest } = params;
    if (!CHECKSUMHASH) return false;
    try { return PaytmChecksum.verifySignature(rest, this.cfg.key, CHECKSUMHASH) === true; } catch { return false; }
  }
}

/** Sign a body the way Paytm does (used by the local Paytm stand-in in the tests). */
export const signBody = (body: string, key: string): Promise<string> => PaytmChecksum.generateSignature(body, key);
export const verifyBody = (body: string, key: string, sig: string): boolean => PaytmChecksum.verifySignature(body, key, sig);
export const signParams = (params: Record<string, string>, key: string): Promise<string> => PaytmChecksum.generateSignature(params, key);
