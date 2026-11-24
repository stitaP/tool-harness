// A local stand-in for Paytm's Create QR / Transaction Status APIs (checks every signature with Paytm's own library).
// node tests/support/paytm-standin.mjs PORT KEY   ·  POST /_pay {orderId, amount, utr} marks a QR as paid (what the customer's UPI app does)
import { createServer } from "node:http";
import { createRequire } from "node:module";
const PaytmChecksum = createRequire(import.meta.url)("paytmchecksum");
const [port, KEY] = [Number(process.argv[2] || 4530), process.argv[3]];
const qrs = {}, paid = {};
createServer(async (req, res) => {
  let s = ""; for await (const c of req) s += c;
  const send = (o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.url === "/_pay") { const j = JSON.parse(s); paid[j.orderId] = j; return send({ ok: true }); }
  const j = JSON.parse(s); const bodyStr = s.slice(s.indexOf('{"body":') + 8, s.lastIndexOf(',"head":'));
  if (!PaytmChecksum.verifySignature(bodyStr, KEY, j.head.signature)) return send({ body: { resultInfo: { resultStatus: "FAILURE", resultCode: "SIG", resultMsg: "checksum mismatch" } } });
  if (req.url === "/paymentservices/qr/create") {
    if (qrs[j.body.orderId]) return send({ body: { resultInfo: { resultStatus: "FAILURE", resultCode: "QR_1033", resultMsg: "duplicate order id" } } });
    qrs[j.body.orderId] = j.body; return send({ body: { resultInfo: { resultStatus: "SUCCESS", resultCode: "QR_0001" }, qrCodeId: "Q" + j.body.orderId, qrData: `upi://pay?pa=paytmqr.standin@paytm&pn=OatEmber&am=${j.body.amount}&tr=${j.body.orderId}` } });
  }
  if (req.url === "/v3/order/status") {
    const p = paid[j.body.orderId];
    if (!p) return send({ body: { resultInfo: { resultStatus: qrs[j.body.orderId] ? "PENDING" : "NO_RECORD_FOUND", resultCode: "402" }, orderId: j.body.orderId } });
    return send({ body: { resultInfo: { resultStatus: "TXN_SUCCESS", resultCode: "01", resultMsg: "Txn Success" }, orderId: j.body.orderId, txnId: "TXN" + Date.now(), bankTxnId: p.utr, txnAmount: String(p.amount), paymentMode: "UPI" } });
  }
  res.writeHead(404); res.end();
}).listen(port, "127.0.0.1", () => console.log("paytm stand-in on", port));
