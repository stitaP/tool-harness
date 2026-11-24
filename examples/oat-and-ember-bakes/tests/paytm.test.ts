import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Paytm, paytmConfigFromEnv, verifyBody, signParams, HOSTS, POLL_AT_S } from "../src/modules/paytm.ts";

const KEY = "TESTKEY_16_CHARS";   // a made-up 16-character key for the local stand-in only

/** A local stand-in for Paytm: refuses a bad signature, remembers created QRs, answers status from `paid`. */
async function standIn(paid: Record<string, { amount: string; utr: string }>) {
  const seen: any[] = [];
  const srv = createServer(async (req, res) => {
    let s = ""; for await (const c of req) s += c;
    const j = JSON.parse(s); seen.push({ path: req.url, j });
    const bodyStr = s.slice(s.indexOf('{"body":') + 8, s.lastIndexOf(',"head":'));
    const ok = verifyBody(bodyStr, KEY, j.head.signature);
    const send = (o: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (!ok) return send({ body: { resultInfo: { resultStatus: "FAILURE", resultCode: "SIG", resultMsg: "checksum mismatch" } } });
    if (req.url === "/paymentservices/qr/create") return send({ body: { resultInfo: { resultStatus: "SUCCESS", resultCode: "QR_0001" }, qrCodeId: "Q1", qrData: `upi://pay?pa=paytm.test@paytm&am=${j.body.amount}&tr=${j.body.orderId}`, image: "iVBOR" } });
    if (req.url === "/v3/order/status") {
      const p = paid[j.body.orderId];
      if (!p) return send({ body: { resultInfo: { resultStatus: "PENDING", resultCode: "402", resultMsg: "Pending" }, orderId: j.body.orderId } });
      return send({ body: { resultInfo: { resultStatus: "TXN_SUCCESS", resultCode: "01", resultMsg: "Txn Success" }, orderId: j.body.orderId, txnId: "2026112411420001", bankTxnId: p.utr, txnAmount: p.amount, paymentMode: "UPI", txnDate: "2026-11-24 11:42:00" } });
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  return { url: `http://127.0.0.1:${(srv.address() as any).port}`, seen, close: () => srv.close() };
}

test("config: none without MID and key; a key of the wrong length is refused; staging is the default host", () => {
  assert.equal(paytmConfigFromEnv({}), null);
  assert.throws(() => paytmConfigFromEnv({ PAYTM_MID: "M", PAYTM_MERCHANT_KEY: "short" }), /16- or 32-character/);
  assert.equal(paytmConfigFromEnv({ PAYTM_MID: "M", PAYTM_MERCHANT_KEY: KEY })!.host, HOSTS.staging);
  assert.equal(paytmConfigFromEnv({ PAYTM_MID: "M", PAYTM_MERCHANT_KEY: KEY, PAYTM_ENV: "production" })!.host, HOSTS.production);
  assert.deepEqual(POLL_AT_S.length, 8);
});

test("createQr signs the body, sends the amount with two decimals, returns the QR data", async () => {
  const s = await standIn({});
  try {
    const p = new Paytm({ mid: "MID123", key: KEY, host: s.url, posId: "WEB_001" });
    const qr = await p.createQr("WEB-00007", 860);
    assert.match(qr.qrData, /am=860\.00/);
    assert.equal(s.seen[0].j.body.amount, "860.00");
    assert.equal(s.seen[0].j.body.businessType, "UPI_QR_CODE");
    const bad = new Paytm({ mid: "MID123", key: "WRONGKEY_16CHARS", host: s.url, posId: "WEB_001" });
    await assert.rejects(bad.createQr("WEB-00008", 100), /checksum mismatch/);
  } finally { s.close(); }
});

test("status: pending, then paid with the bank reference; a different amount is not 'paid'", async () => {
  const paid: Record<string, { amount: string; utr: string }> = {};
  const s = await standIn(paid);
  try {
    const p = new Paytm({ mid: "MID123", key: KEY, host: s.url, posId: "WEB_001" });
    assert.equal((await p.status("WEB-00007", 860)).state, "pending");
    paid["WEB-00007"] = { amount: "860.00", utr: "432918765012" };
    const st = await p.status("WEB-00007", 860);
    assert.equal(st.state, "paid"); assert.equal(st.bankTxnId, "432918765012"); assert.equal(st.amountOk, true);
    paid["WEB-00009"] = { amount: "1.00", utr: "999918765012" };
    const short = await p.status("WEB-00009", 860);
    assert.equal(short.state, "error"); assert.match(short.message!, /differs/);
    assert.equal((await new Paytm({ mid: "M", key: KEY, host: "http://127.0.0.1:9", posId: "W" }).status("WEB-00001")).state, "error");   // unreachable
  } finally { s.close(); }
});

test("verifyCallback: Paytm's S2S callback is accepted only with a valid CHECKSUMHASH", async () => {
  const p = new Paytm({ mid: "MID123", key: KEY, host: "http://x", posId: "W" });
  const params = { ORDERID: "WEB-00007", MID: "MID123", TXNAMOUNT: "860.00", STATUS: "TXN_SUCCESS", BANKTXNID: "432918765012" };
  const CHECKSUMHASH = await signParams({ ...params }, KEY);
  assert.equal(p.verifyCallback({ ...params, CHECKSUMHASH }), true);
  assert.equal(p.verifyCallback({ ...params, TXNAMOUNT: "1.00", CHECKSUMHASH }), false);
  assert.equal(p.verifyCallback({ ...params }), false);
});
