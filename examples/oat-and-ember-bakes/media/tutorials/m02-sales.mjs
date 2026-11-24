import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
export default {
  id: "m02-sales-team-app", url: `${MB}/m/?frame`, setup: (p) => demoSignIn(p, "sales"),
  steps: [
    { say: "The sales team app. Sales takes orders, looks after leads, retailers and distributors, and follows the month's targets.",
      do: (h) => h.title(titleCard(2, "Sales team", "Take orders, collect payment, manage leads and follow your target", ["Today", "New order", "Payment link", "Leads", "CRM dashboard"], S, N)) },
    { cap: "<b>Today</b>: my orders, my target, the leaderboard", say: "The today tab shows the orders you took, your progress against this month's target, and the team leaderboard. Below are the follow ups due today.",
      do: async (h) => { await h.title(null); await h.wait(600); await h.scroll("#app", 500); await h.wait(1500); await h.scroll("#app", -800); } },
    { cap: "<b>New order</b>: <b>+ / −</b> for each cookie", say: "The new order tab. Use plus and minus for each cookie. The subtotal updates as you go. Delivery is free above five hundred and ninety nine rupees.",
      do: async (h) => { await tabTo(h, "order"); await h.click('[data-p="SKU-001"]', { after: 350 }); await h.click('[data-p="SKU-001"]', { after: 350 }); await h.click('[data-p="SKU-005"]', { after: 350 }); await h.click('[data-p="SKU-003"]', { after: 700 }); } },
    { cap: "Customer details → <b>Place order</b>", say: "Enter the customer's name, mobile, delivery or pickup, and the pincode. Then press place order.",
      do: async (h) => { await h.scroll("#app", 700); await h.type("#oName", "Hotel Daspalla (sample)", { delay: 40 }); await h.type("#oPhone", "9000077777", { delay: 50 }); await h.type("#oPin", "530003", { delay: 70 }); await h.click("#oPlace", { after: 1800 }); } },
    { cap: "<b>Copy payment link</b> · or <b>Mark paid</b> with the UTR", say: "The order is placed with a U P I payment. Copy the payment link and send it to the customer. If they pay in front of you, type the twelve digit U T R from their app and press mark paid. The order now counts towards your target.",
      do: async (h) => { await h.click("#shL", { after: 1000 }); await h.type("#shU", "612300077777", { delay: 60 }); await h.click("#shP", { after: 1600 }); } },
    { cap: "<b>Leads</b>: change the stage or follow-up → <b>Save</b>", say: "The leads tab lists every lead, retailer and distributor. Change the stage or the next follow up date, and press save.",
      do: async (h) => { await tabTo(h, "leads"); await h.select("#ls-1", "Qualified"); await h.click("#lu-1", { after: 1400 }); } },
    { cap: "<b>＋ Add lead / retailer / distributor</b>", say: "Press add to record a new business: its type, name, stage, follow up date and where it came from.",
      do: async (h) => { await h.click("#lNew", { after: 900 }); await h.select("#nK", "retailer"); await h.type("#nN", "Beach Road Bakers (sample)", { delay: 40 }); await h.select("#nS", "Proposal"); await h.click("#nGo", { after: 1500 }); } },
    { cap: "<b>CRM</b> dashboard: funnel, sources, win rate", say: "The C R M tab is the dashboard: leads, retailers and distributors, the win rate, the sales funnel by stage, where leads come from, and the follow ups due. Next: the customer support app.",
      do: async (h) => { await tabTo(h, "crm"); await h.wait(1200); await h.scroll("#app", 700); await h.wait(1800); } },
  ],
};
