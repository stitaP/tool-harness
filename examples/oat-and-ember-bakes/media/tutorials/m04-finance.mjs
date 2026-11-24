import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
export default {
  id: "m04-finance-team-app", url: `${MB}/m/?frame`,
  setup: (p) => demoSignIn(p, "finance", [
    ["shop/order", { lines: [{ sku: "SKU-006", qty: 2 }], name: "Swathi (sample)", phone: "9000044444", pincode: "530045", fulfilment: "delivery" }],
    ["refunds/request", { order_id: "WEB-00002", reason: "Box arrived crushed" }],
  ]),
  steps: [
    { say: "The finance team app. Finance sees the day's money, marks payments, matches the bank statement, and approves refunds.",
      do: (h) => h.title(titleCard(4, "Finance team", "Today's money, payments, the bank statement and refunds", ["Today", "Mark paid", "Bank statement", "Approve refunds", "Record refund sent"], S, N)) },
    { cap: "<b>Today</b>: received · refunded · net · GST inside", say: "The today tab shows the money received today, refunds, net sales, and the eighteen percent G S T included in it. Below is what is still to collect, and the go live checklist for payments.",
      do: async (h) => { await h.title(null); await h.wait(600); await h.point(".kpis", { ms: 2400 }); await h.unring(); await h.scroll("#app", 500); await h.wait(1200); await h.scroll("#app", -800); } },
    { cap: "<b>Payments</b>: type the UTR → <b>Mark paid</b>", say: "The payments tab lists orders waiting for payment. If a customer sends proof of payment, type its twelve digit U T R and press mark paid.",
      do: async (h) => { await tabTo(h, "pay"); await h.type('[id^="u-WEB-00001"]', "612300005555", { delay: 60 }); await h.click('[id^="up-WEB-00001"]', { after: 1500 }); } },
    { cap: "<b>Bank</b>: choose the CSV, or paste it → <b>Match payments</b>", say: "The bank tab. Each day, choose the statement file downloaded from the bank, or paste it. For this video we fill a sample statement. Then press match payments.",
      do: async (h) => { await tabTo(h, "bank"); await h.click("#bS", { after: 1000 }); await h.click("#bM", { after: 1800 }); } },
    { cap: "Paid · <b>To confirm</b> · Not matched", say: "Payments with an order reference are marked paid at once. A payment with the right amount but no reference waits under to confirm. Check the name and amount, and press confirm. Credits that match no order are listed below.",
      do: async (h) => { await h.scroll("#app", 300); await h.wait(1000); const c = await h.page.$('[id^="bc-"]'); if (c) await h.click('[id^="bc-"]', { after: 1500 }); else await h.wait(1500); await h.scroll("#app", 400); } },
    { cap: "<b>Refunds</b>: <b>Approve</b> · or <b>Reject</b> with a note", say: "The refunds tab. Support sent a refund request for a crushed box. Approve it. To reject, a note is required.",
      do: async (h) => { await tabTo(h, "refunds"); await h.click('[id^="fa-"]', { after: 1500 }); } },
    { cap: "Send it from the bank app → <b>Record refund sent</b>", say: "Send the money from the company's bank app. Then type the refund's U T R, and press record refund sent. That's the finance app. Next: procurement.",
      do: async (h) => { await h.type('[id^="fu-"]', "612399990000", { delay: 60 }); await h.click('[id^="fs-"]', { after: 1600 }); } },
  ],
};
