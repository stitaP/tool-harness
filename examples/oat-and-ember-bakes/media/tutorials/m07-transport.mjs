import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
export default {
  id: "m07-transportation-team-app", url: `${MB}/m/?frame`,
  setup: (p) => demoSignIn(p, "transport", [["payments/manual", { payment_id: "upi_CC-00001-1", utr: "612300005555" }]]),
  steps: [
    { say: "The transportation team app. Transportation looks after the electric vans: their batteries, the day's routes, and the pickups from vendors.",
      do: (h) => h.title(titleCard(7, "Transportation team", "Vans, the day's routes on free maps, and vendor pickups", ["Vans", "Plan routes", "Run sheets", "Assign pickups", "Vendor transport"], S, N)) },
    { cap: "<b>Vans</b>: battery, range and payload", say: "The vans tab shows each van's battery, its range, and how much it can carry. The plates are still an owner input.",
      do: async (h) => { await h.title(null); await h.wait(500); await h.point(".card", { ms: 2000 }); await h.unring(); } },
    { cap: "<b>Routes</b> → <b>Plan routes</b>", say: "The routes tab. Pick the date and press plan routes. The route planner uses real Visakhapatnam roads from Open Street Map, and keeps each van within its load and battery range.",
      do: async (h) => { await tabTo(h, "routes"); await h.click("#tPlan", { after: 3500 }); } },
    { cap: "The map and the <b>run sheet</b> for each van", say: "The map shows each route from the kitchen. Below it, the run sheet lists every stop in order, with the arrival time and kilos. Pickups are purple.",
      do: async (h) => { await h.point("#map", { ring: false, ms: 2200 }); await h.scroll("#app", 500); await h.wait(2000); await h.scroll("#app", -800); } },
    { cap: "<b>Pickups</b>: pick a van → <b>Assign</b> → <b>Collected</b>", say: "The pickups tab. For a pickup our van collects, choose the van and press assign. When the driver has the goods, press collected.",
      do: async (h) => { await tabTo(h, "pickups"); await h.point("[data-as]", { ms: 1000 }); await h.click("[data-col]", { after: 1500 }); } },
    { cap: "Vendor transport: <b>Mark dispatched → in transit → delivered</b>", say: "When the vendor brings the goods in their own vehicle, follow it step by step: dispatched, in transit, and delivered. That's the transportation app. Thank you for watching.",
      do: async (h) => { await h.click('[data-s="dispatched"]', { after: 1300 }); await h.click('[data-s="in_transit"]', { after: 1300 }); await h.click('[data-s="delivered"]', { after: 1600 }); } },
  ],
};
