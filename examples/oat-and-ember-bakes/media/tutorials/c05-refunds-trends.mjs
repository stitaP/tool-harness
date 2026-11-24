import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c05-refunds-and-trends", url: BASE,
  setup: async (p) => {
    await fresh(p, "dashboard", [["chat", { session: "s1", text: "I want a refund for WEB-00002, the pack was broken" }]]);
    // a second paid order with its own refund request, to show rejecting
    await p.request.post(`${BASE}/api/` + "payments/manual", { data: { payment_id: "upi_CC-00001-1", utr: "612300005555" } }).catch(() => {});
    await p.request.post(`${BASE}/api/` + "refunds/request", { data: { order_id: "WEB-00001", reason: "changed my mind" } });
    await p.reload(); await p.waitForTimeout(1200);
  },
  steps: [
    { say: "Tutorial five. Refunds and trends. Every refund needs a person's approval, and trends appear in the shop only after the owners approve them.",
      do: (h) => h.title(titleCard(5, "Refunds and trends", "Approve or reject refunds, record the money sent, and choose which trends the shop shows", ["Approve", "Reject with a note", "Record refund sent", "Approve trends", "Hide trends"])) },
    { cap: "Open <b>Refunds</b>", say: "Open refunds. Each request shows the order, the reason, the amount, and its status. Waiting for approval means nothing has been paid.",
      do: async (h) => { await h.title(null); await nav(h, "refunds"); await h.point(".card table", { ms: 1600 }); await h.unring(); } },
    { cap: "<b>Reject</b> needs a note for the customer", say: "To reject a request, a note is required. If you press reject without one, the console refuses and tells you why.",
      do: async (h) => { await h.click("#rr-RF-00002", { after: 1500 }); } },
    { cap: "Write the note, then <b>Reject</b>", say: "We write the note: opened pack, not eligible. Now reject works.",
      do: async (h) => { await h.type("#rn-RF-00002", "Opened pack, not eligible", { delay: 50 }); await h.click("#rr-RF-00002", { after: 1500 }); } },
    { cap: "<b>Approve</b> the broken-pack refund", say: "The broken pack request is fair, so we approve it. The status changes to approved, send money.",
      do: async (h) => { await h.click("#ra-RF-00001", { after: 1500 }); } },
    { cap: "Send the money from the bank app, then <b>Record refund sent</b>", say: "Send the refund from the company's bank app. Then type its twelve digit U T R and press record refund sent. The order is marked refunded.",
      do: async (h) => { await h.type("#ru-RF-00001", "612399998888", { delay: 70 }); await h.click("#rs-RF-00001", { after: 1600 }); } },
    { cap: "Open <b>Trends</b>", say: "Now trends. Open trends. These are cookie trends from industry reports, matched to our cookies, with a link to each report.",
      do: async (h) => { await nav(h, "trends"); await h.point(".card table", { ms: 1500 }); await h.unring(); } },
    { cap: "<b>Approve for shop</b>", say: "Brookies match our Delight Chocoflow cookie. Press approve for shop. Berry cookies match our strawberry cookie, so we approve that too.",
      do: async (h) => { await h.click("#tr-brookie", { after: 1100 }); await h.click("#tr-berry", { after: 1100 }); } },
    { cap: "The shop now shows the <b>Trending worldwide</b> strip", say: "Open the shop front. The trending strip now shows the approved trends, linked to our cookies.",
      do: async (h) => { await nav(h, "shop"); await h.point("#trendStrip", { ms: 2200 }); await h.unring(); } },
    { cap: "<b>Hide</b> takes a trend off the shop", say: "Back in trends, hide takes a trend off the shop again. Next, tutorial six: production.",
      do: async (h) => { await nav(h, "trends"); await h.click("#tr-berry", { after: 1200 }); } },
  ],
};
