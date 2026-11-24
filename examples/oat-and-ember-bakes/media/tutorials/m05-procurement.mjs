import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
import { writeFileSync } from "node:fs";
const S = "Oat & Ember Team app", N = 7;
const PDF = new URL("./out/cocoa-CC-07.pdf", import.meta.url).pathname;
writeFileSync(PDF, "%PDF-1.4\n% sample lab report for the procurement tutorial\n");
export default {
  id: "m05-procurement-team-app", url: `${MB}/m/?frame`, setup: (p) => demoSignIn(p, "procurement"), onDialog: () => "accept",
  steps: [
    { say: "The procurement team app. Procurement buys the raw materials. They run live auctions, look after vendors, check lab reports, and book pickups.",
      do: (h) => h.title(titleCard(5, "Procurement team", "Live auctions, vendors, lab reports and pickups — on the phone", ["Start an auction", "Phone bids", "Vendors", "Lab reports", "Pickups"], S, N)) },
    { cap: "<b>Auctions</b> → <b>Start an auction</b>", say: "The auctions tab. Press start an auction. Enter what to buy, the quantity, and how long it runs.",
      do: async (h) => { await h.title(null); await h.click("#aNew", { after: 900 }); await h.type("#nI", "Dutch cocoa powder", { delay: 50 }); await h.type("#nQ", "120", { delay: 90 }); await h.type("#nM", "5", { clear: true, delay: 90 }); } },
    { cap: "<b>Open auction</b>: live with a countdown", say: "Press open auction. It is live, with a countdown and the best price so far. Every qualified vendor is invited.",
      do: async (h) => { await h.click("#nGo", { after: 1800 }); } },
    { cap: "<b>Enter a phone bid</b> when a vendor calls", say: "When a vendor phones in a bid, press enter a phone bid, choose the vendor and the price per kilo. The same rules apply as online: each bid must beat the best price by fifty paise.",
      do: async (h) => { await h.click("[data-bid]", { after: 900 }); await h.type("#bP", "540", { delay: 90 }); await h.click("#bGo", { after: 1500 }); await h.click("[data-bid]", { after: 900 }); await h.select("#bV", { index: 1 }); await h.type("#bP", "532", { delay: 90 }); await h.click("#bGo", { after: 1500 }); } },
    { cap: "<b>End now</b> → the lowest bid wins", say: "End now closes the auction. The lowest bid wins, and the winner is shown.",
      do: async (h) => { await h.click("[data-end]", { after: 2200 }); } },
    { cap: "<b>Vendors</b>: <b>Qualify</b> or <b>Stop bidding</b> · <b>Add vendor</b>", say: "The vendors tab lists every vendor. Qualify lets a vendor bid. Stop bidding takes them out. Add vendor adds a new one.",
      do: async (h) => { await tabTo(h, "vendors"); await h.scroll("#app", 500); await h.click('[data-q="V-004"]', { after: 1400 }); await h.scroll("#app", -800); await h.point("#vNew", { ms: 1200 }); await h.unring(); } },
    { cap: "<b>Lab</b> → <b>Upload a report</b> (or photograph it)", say: "The lab tab. Upload a report: choose the vendor, the material, batch, lab and date, type each result, and choose the file. On a phone, you can photograph the report.",
      do: async (h) => { await tabTo(h, "reports"); await h.click("#rNew", { after: 900 }); await h.select("#uV", "V-003"); await h.type("#uM", "Cocoa powder", { delay: 50 }); await h.type("#uB", "CC-07", { delay: 70 }); await h.type("#uL", "NABL lab (sample)", { delay: 35 }); await h.page.fill("#uD", "2026-11-19"); await h.type("#uR", "moisture: 4.2%", { delay: 40 }); await h.page.setInputFiles("#uF", PDF); await h.click("#uGo", { after: 1600 }); } },
    { cap: "<b>Accept</b> · or <b>Reject</b> with a note", say: "New reports wait for review. Accept a good one. To reject, write a note for the vendor first.",
      do: async (h) => { await h.click('[id^="ra-TR-00002"]', { after: 1500 }); } },
    { cap: "<b>Pickups</b> → <b>Book a pickup</b>", say: "The pickups tab. Book a pickup: the vendor, purchase order, weight, area, date and time window, and whether our van collects it or the vendor brings it. The transportation team then puts it on a van. Next: the delivery team app.",
      do: async (h) => { await tabTo(h, "pickups"); await h.click("#pNew", { after: 900 }); await h.type("#kPO", "PO-0012", { delay: 60 }); await h.type("#kKg", "120", { delay: 80 }); await h.click("#kGo", { after: 1600 }); } },
  ],
};
