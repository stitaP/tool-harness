// Renders generic UPI "payment successful" screens (no real app's branding) as phone screenshots, with known answers in answers.json.
import { createRequire } from "node:module"; import { join } from "node:path"; import { writeFileSync } from "node:fs";
const require = createRequire(join(process.env.HOME, "Documents/GitHub/tool-harness/agent/package.json"));
const { chromium } = require("playwright-core");
const OUT = new URL("./fixtures/", import.meta.url).pathname;
const cases = [
  { id: "light", utr: "432918765012", amt: "860", style: "background:#fff;color:#111", ok: "Payment Successful", lab: "UPI Ref. No", extra: "Transaction ID: T2611241130045512" },
  { id: "dark", utr: "509871234466", amt: "1,240.00", style: "background:#101418;color:#e8eef3", ok: "Paid successfully", lab: "UTR", extra: "Order ID: WEB-00004" },
  { id: "card", utr: "611204987321", amt: "380", style: "background:#eef3ff;color:#1b2340", ok: "Money sent", lab: "UPI transaction ID", extra: "Google ID: CICAgKpr4n9mXg" },
  { id: "failed", utr: "700112233445", amt: "520", style: "background:#fff;color:#111", ok: "Payment Failed", lab: "UPI Ref No", extra: "Money will not be debited" },
];
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 }); const p = await ctx.newPage();
const ans = {};
for (const c of cases) {
  await p.setContent(`<body style="margin:0;font-family:-apple-system,Helvetica,Arial;${c.style}"><div style="padding:60px 24px;text-align:center">
    <div style="width:72px;height:72px;border-radius:50%;margin:0 auto 18px;background:${c.id === "failed" ? "#d93025" : "#1e9e5a"}"></div>
    <div style="font-size:22px;font-weight:600">${c.ok}</div><div style="font-size:40px;font-weight:700;margin:14px 0">₹${c.amt}</div>
    <div style="font-size:15px;opacity:.8">to Oat &amp; Ember Bakes</div><div style="font-size:14px;opacity:.7">oatember@ptys</div>
    <div style="text-align:left;margin-top:36px;font-size:15px;line-height:2"><div>24 Nov 2026, 11:42 am</div><div>${c.lab}</div><div style="font-weight:600">${c.utr}</div><div>${c.extra}</div><div>From: Savings account ••4421</div></div></div></body>`);
  await p.screenshot({ path: OUT + c.id + ".png" });
  ans[c.id] = { utr: c.utr, amount: Number(c.amt.replace(/,/g, "")), status: c.id === "failed" ? "failed" : "success" };
}
writeFileSync(OUT + "answers.json", JSON.stringify(ans, null, 1)); await b.close(); console.log("ok", Object.keys(ans));
