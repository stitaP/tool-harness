import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c01-getting-started-dashboard", url: BASE, setup: (p) => fresh(p, "dashboard"),
  steps: [
    { say: "Welcome to the Oat and Ember console. This is the web app for running the bakery: selling, making, buying, delivery and customers. This first tutorial shows how to find your way around, and what the dashboard tells you.",
      do: (h) => h.title(titleCard(1, "Getting started and the dashboard", "Find your way around the console and read the day at a glance", ["The menu", "Top bar", "Today's numbers", "Quick actions", "Activity"])) },
    { cap: "The <b>menu</b> on the left groups every screen", say: "The menu on the left groups every screen. Selling has the shop front, chat orders, orders, payments, refunds and trends. Then making, buying, delivery, customers, and the owner settings.",
      do: async (h) => { await h.title(null); await h.wait(400); for (const id of ["dashboard", "shop", "chat", "orders", "payments", "refunds", "trends", "production", "vendors", "auctions", "reports", "pickups", "fleet", "crm", "settings"]) await h.point(`#nav-${id}`, { ms: 330 }); await h.unring(); } },
    { cap: "Numbers beside a menu item = <b>things waiting for you</b>", say: "A number beside a menu item means something is waiting for you. Here, one order is waiting for payment, and one lab report is waiting for review.",
      do: async (h) => { await h.point("#nav-orders", { ms: 1400 }); await h.point("#nav-reports", { ms: 1400 }); await h.unring(); } },
    { cap: "The top bar: <b>sample UPI warning</b> and today's date", say: "The top bar shows today's date. The orange badge says the console is still using a sample U P I I D. Payment links only work for real once the owners enter the company's U P I I D in settings.",
      do: async (h) => { await h.point("#upiBadge", { ms: 2200 }); await h.point("#today", { ms: 900 }); await h.unring(); } },
    { cap: "Today's numbers: <b>orders · paid sales · awaiting payment · refunds</b>", say: "The first row shows today's orders, how much has been paid, how much is still waiting for payment, and refunds that need a person's decision.",
      do: async (h) => { for (const k of ["#kpiOrders", "#kpiPaid", "#kpiWaiting", "#kpiRefunds"]) await h.point(k, { ms: 1100 }); await h.unring(); } },
    { cap: "Second row: <b>production · auctions · lab reports · vans</b>", say: "The second row shows the last production day against the target of six hundred packets, live auctions, lab reports to review, and the vans with today's planned kilometres.",
      do: async (h) => { await h.scroll("#page", 140); const cards = await h.page.$$(".grid.g4:nth-of-type(2) .card"); for (let i = 0; i < 4; i++) await h.point(`#page > .grid:nth-of-type(2) > .card:nth-child(${i + 1})`, { ms: 1000 }); await h.unring(); void cards; } },
    { cap: "<b>Quick actions</b> jump straight to the common jobs", say: "Quick actions jump straight to the most common jobs: a new shop order, a chat order, matching the bank statement, logging production, starting an auction, and planning today's routes. Let's try one.",
      do: async (h) => { for (const id of ["qaShop", "qaChat", "qaStatement", "qaProd", "qaAuction", "qaRoutes"]) await h.point("#" + id, { ms: 650 }); await h.unring(); } },
    { cap: "Click <b>Log production</b> → it opens the Production screen", say: "Click log production, and the console opens the production screen. The dashboard link in the menu brings you back.",
      do: async (h) => { await h.click("#qaProd", { after: 1800 }); await nav(h, "dashboard"); } },
    { cap: "<b>Cookie demand</b> and the <b>activity</b> list", say: "Cookie demand ranks the cookies by packs ordered, from both the shop and the chat. The activity list on the right records everything that happens, newest first.",
      do: async (h) => { await h.scroll("#page", 400); await h.point(".bars", { ms: 1800 }); await h.point(".feed", { ms: 1800 }); await h.unring(); } },
    { cap: "The note at the bottom: <b>live payments are off</b> until go-live items are done", say: "At the bottom, a note reminds you that live payments stay off until the go live items are done. Click settings to see them. That is tutorial ten. Next, tutorial two: the shop front.",
      do: async (h) => { await h.scroll("#page", 400); await h.point("#liveNote", { ms: 2500 }); await h.unring(); } },
  ],
};
