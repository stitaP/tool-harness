import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c09-fleet-routes-and-crm", url: BASE,
  setup: async (p) => {
    await fresh(p, "dashboard", [
      ["shop/order", { lines: [{ sku: "SKU-002", qty: 4 }], name: "Madhu (sample)", phone: "9000012345", pincode: "530048", fulfilment: "delivery" }],
      ["shop/order", { lines: [{ sku: "SKU-006", qty: 3 }], name: "Rushi Resort (sample)", phone: "9000054321", pincode: "530045", fulfilment: "delivery" }],
    ]);
    const st = (await (await p.request.get(`${BASE}/api/state`)).json()).state;
    let n = 0; for (const o of st.orders) if (o.pay.status === "created") await p.request.post(`${BASE}/api/payments/manual`, { data: { payment_id: o.payment_id, utr: String(612300009000 + ++n) } });
    await p.reload(); await p.waitForTimeout(1200);
  },
  steps: [
    { say: "Tutorial nine. Fleet and routes, and the C R M. We plan the day's routes for the electric vans on real roads, follow a van on the map, and then manage leads, retailers and distributors.",
      do: (h) => h.title(titleCard(9, "Fleet, routes and the CRM", "Plan routes on free maps, follow the vans, and manage the sales pipeline", ["Vans", "Plan routes", "Run sheets", "Tracking", "Geofences", "CRM pipeline"])) },
    { cap: "Open <b>Fleet & routes</b>: the vans", say: "Open fleet and routes. Each van shows its battery, its range, and its payload. Registration plates are still an owner input.",
      do: async (h) => { await h.title(null); await nav(h, "fleet"); await h.point("#van-EV-01", { ms: 1200 }); await h.point("#van-EV-02", { ms: 1000 }); await h.unring(); } },
    { cap: "Pick the date → <b>Plan routes</b>", say: "Pick the date and press plan routes. The console takes every paid delivery order and every pickup for our vans, and asks the route planner, VROOM, to plan them on Open Street Map roads, within each van's load and battery range.",
      do: async (h) => { await h.point("#flDate", { ms: 800 }); await h.click("#flPlan", { after: 3500 }); } },
    { cap: "The plan: <b>engine · kilometres · driving time · every stop covered</b>", say: "The badges show the planner used, the total kilometres, the driving time, and that every stop is covered. The map shows each van's route on real roads, from the kitchen in Example Estate.",
      do: async (h) => { await h.point(".card .row .badge.ok", { ms: 1400 }); await h.point("#map", { ring: false, ms: 2600 }); await h.unring(); } },
    { cap: "<b>Run sheets</b>: arrival times and the load after each stop", say: "Below the map, each van gets a run sheet: when it arrives at each stop, the kilos picked up or delivered, and its load after the stop. Give it to the driver.",
      do: async (h) => { await h.scroll("#page", 620); await h.wait(2600); await h.scroll("#page", -620); } },
    { cap: "<b>▶ Play tracking</b> (simulated until Traccar runs)", say: "Play tracking shows how live tracking will look. The van moves along its route. Traccar reports speed in knots, and the console converts it to kilometres per hour. These positions are simulated until the owners' phones run Traccar.",
      do: async (h) => { await h.click("#flPlay", { after: 5200 }); await h.point("#trackInfo", { ms: 1500 }); await h.unring(); } },
    { cap: "<b>Geofences</b>: alerts at the kitchen, vendors and delivery points", say: "Geofences raise an alert when a van arrives or leaves the kitchen, a vendor or a delivery point. Their exact locations are still owner inputs.",
      do: async (h) => { await h.scroll("#page", 1400); await h.wait(2200); } },
    { cap: "Open <b>CRM</b>: counts and the <b>sales pipeline</b>", say: "Now the C R M. The top shows leads, retailers, distributors and the win rate. The pipeline shows each business by stage, from new to closed won.",
      do: async (h) => { await nav(h, "crm"); await h.point(".pipe", { ms: 2400 }); await h.unring(); } },
    { cap: "Change the <b>stage</b> or <b>follow-up date</b> → <b>Save</b>", say: "To move a business along, change its stage, or set its next follow up date, and press save. Green Basket Organics moves to qualified.",
      do: async (h) => { await h.scroll("#page", 330); await h.select("#cs-1", "Qualified"); await h.click("#cu-1", { after: 1400 }); } },
    { cap: "<b>Add to the CRM</b>: type · name · stage · follow-up · source", say: "To add a new business, choose its type, enter the name, the stage, the follow up date and where it came from, then press add.",
      do: async (h) => { await h.select("#cK", "retailer"); await h.type("#cN", "Vizag Tea House (sample)", { delay: 45 }); await h.select("#cS", "Proposal"); await h.click("#cAdd", { after: 1500 }); } },
    { cap: "<b>Follow-ups due</b> today", say: "Follow ups due lists who to call today. Chat customers are added as leads automatically. Last, tutorial ten: owner settings.",
      do: async (h) => { await h.point(".grid.g32 .card:nth-child(2) h3", { ms: 2200 }); await h.unring(); } },
  ],
};
