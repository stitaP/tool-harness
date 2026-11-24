import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
let codes = {};
export default {
  id: "m06-delivery-team-app", url: `${MB}/m/?frame`,
  setup: async (p) => {
    const st = await demoSignIn(p, "delivery", [
      ["payments/manual", { payment_id: "upi_CC-00001-1", utr: "612300005555" }],
      ["shop/order", { lines: [{ sku: "SKU-004", qty: 3 }], name: "Madhu (sample)", phone: "9000012345", pincode: "530048", fulfilment: "delivery" }],
    ]);
    codes = Object.fromEntries((st.deliveries ?? []).map((d) => [d.order_id, d.code]));
  },
  steps: [
    { say: "The delivery team app. Drivers see the paid orders to deliver, start each delivery, and confirm it with the customer's four digit code.",
      do: (h) => h.title(titleCard(6, "Delivery team", "Your deliveries, the route, and delivery codes at the door", ["Start a delivery", "Call and map", "Delivery code", "Not delivered", "Route"], S, N)) },
    { cap: "<b>Deliveries</b>: every paid order to deliver", say: "The deliveries tab lists every paid order waiting to be delivered: the customer, the order, the packs and the area.",
      do: async (h) => { await h.title(null); await h.wait(600); await h.point(".item", { ms: 1800 }); await h.unring(); } },
    { cap: "Pick your van → <b>Start</b>", say: "When you leave the kitchen, choose your van and press start. The order is now out for delivery.",
      do: async (h) => { await h.click('[data-go="WEB-00002"]', { after: 1500 }); } },
    { cap: "<b>📞 Call</b> and <b>🧭 Map</b>", say: "Call phones the customer. Map opens the address on Open Street Map.",
      do: async (h) => { await h.point('a[href^="tel:"]', { ms: 1200 }); await h.point('a[href*="openstreetmap"]', { ms: 1200 }); await h.unring(); } },
    { cap: "A wrong code is refused", say: "At the door, ask for the customer's delivery code. A wrong code is refused. After three wrong codes, the app asks you to call the customer.",
      do: async (h) => { await h.type('[id="dc-WEB-00002"]', "0000", { delay: 120 }); await h.click('[data-done="WEB-00002"]', { after: 1800 }); } },
    { cap: "The right code → <b>Delivered</b>", say: "The customer reads out the right code. Press delivered. The delivery is confirmed.",
      do: async (h) => { await h.type('[id="dc-WEB-00002"]', codes["WEB-00002"] ?? "1234", { clear: true, delay: 140 }); await h.click('[data-done="WEB-00002"]', { after: 1800 }); } },
    { cap: "<b>Not delivered…</b> → choose why → <b>Try again</b> later", say: "If you cannot deliver, press not delivered and choose why, for example the customer was not at home. Later, try again puts it back in the van list.",
      do: async (h) => { await h.click('[data-go="WEB-00001"]', { after: 1300 }); await h.click('[data-fail="WEB-00001"]', { after: 900 }); await h.click("#fGo", { after: 1500 }); await h.click('[data-retry="WEB-00001"]', { after: 1400 }); } },
    { cap: "<b>Route</b>: today's route on the map", say: "The route tab shows today's route on the map, with every stop in order. If no route is planned yet, press plan today's routes.",
      do: async (h) => { await tabTo(h, "route"); const b = await h.page.$("#rPlan"); if (b) await h.click("#rPlan", { after: 3500 }); await h.wait(1500); } },
    { cap: "<b>Done</b>: today's delivered orders", say: "The done tab lists what you delivered today. Next: the transportation team app.",
      do: async (h) => { await tabTo(h, "done"); await h.wait(1500); } },
  ],
};
