import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
const bid = async (h, vendorIdx, price) => { await h.select("#bv-AU-001", { index: vendorIdx }); await h.type("#bp-AU-001", String(price), { clear: true, delay: 90 }); await h.click("#bb-AU-001", { after: 1300 }); };
export default {
  id: "c07-vendors-and-live-auctions", url: BASE, setup: (p) => fresh(p, "dashboard"), onDialog: () => "accept",
  steps: [
    { say: "Tutorial seven. Vendors and live auctions. We add a vendor, decide who may bid, and buy ragi flour with a live reverse auction, where vendors bid the price down.",
      do: (h) => h.title(titleCard(7, "Vendors and live auctions", "Add vendors, qualify them, run a live reverse auction and see the winner", ["Add a vendor", "Qualify", "Start an auction", "Bids and rules", "End or cancel"])) },
    { cap: "Open <b>Vendors</b>", say: "Open vendors. Each vendor shows what they supply, their phone, their lab reports, and whether they can bid.",
      do: async (h) => { await h.title(null); await nav(h, "vendors"); await h.point(".card:nth-child(2) table", { ms: 1500 }); await h.unring(); } },
    { cap: "<b>Add vendor</b>: name · materials · phone", say: "To add a vendor, enter the name, the materials they supply, and their phone, then press add vendor.",
      do: async (h) => { await h.type("#vName", "Simhachalam Mills (sample)", { delay: 45 }); await h.type("#vMat", "Foxtail millet flour", { delay: 45 }); await h.type("#vPhone", "90000 00005", { delay: 60 }); await h.click("#vAdd", { after: 1400 }); } },
    { cap: "<b>Qualify</b> lets a vendor bid · <b>Remove</b> stops them", say: "Only qualified vendors are invited to auctions. Press qualify for the new vendor. Remove takes a vendor out of bidding.",
      do: async (h) => { await h.click("#vq-V-005", { after: 1300 }); } },
    { cap: "Open <b>Auctions</b> · fill <b>what · how much · how long</b>", say: "Open auctions. Enter what to buy, sprouted ragi flour, five hundred kilos, and how long the auction runs. We use two minutes.",
      do: async (h) => { await nav(h, "auctions"); await h.type("#aItem", "Sprouted ragi flour", { delay: 50 }); await h.type("#aQty", "500", { delay: 90 }); await h.type("#aMin", "2", { clear: true, delay: 90 }); } },
    { cap: "<b>Open auction</b>: it is live with a countdown", say: "Press open auction. It is live, with a countdown. Every qualified vendor is invited. Vendors bid from their own screen. Here we place bids on their behalf to show the rules.",
      do: async (h) => { await h.click("#aOpen", { after: 1600 }); await h.point(".clock", { ms: 1200 }); await h.unring(); } },
    { cap: "Vendors bid the price <b>down</b>", say: "Vizag Millets opens at sixty two rupees a kilo. Araku Grains bids sixty one.",
      do: async (h) => { await bid(h, 0, 62); await bid(h, 1, 61); } },
    { cap: "Rule: each bid must beat the best by <b>₹0.50</b>", say: "Godavari Agro tries sixty point eight. That is only twenty paise lower, so the bid is refused, and the reason is shown.",
      do: async (h) => { await bid(h, 2, 60.8); await h.wait(600); } },
    { cap: "Rule: only <b>qualified</b> vendors can bid", say: "Unknown Traders tries to bid fifty rupees. They are not qualified, so this bid is refused too.",
      do: async (h) => { await bid(h, 4, 50); await h.wait(600); } },
    { cap: "Rule: a bid in the last 2 minutes <b>extends the close</b>", say: "Godavari Agro bids sixty. Because the auction is in its last two minutes, the close moves two minutes later, so nobody can win with a last second bid.",
      do: async (h) => { await bid(h, 2, 60); await h.point(".clock", { ms: 1800 }); await h.unring(); } },
    { cap: "<b>End now</b> closes it early · the lowest bid wins", say: "Press end now to close the auction early. The lowest bid wins: Godavari Agro, at sixty rupees a kilo.",
      do: async (h) => { await h.click("#ae-AU-001", { after: 2400 }); } },
    { cap: "<b>Cancel auction</b> stops one without a winner", say: "Cancel auction stops a live auction with no winner. It asks you to confirm first. Next, tutorial eight: lab reports and pickups.",
      do: async (h) => { await h.type("#aItem", "Jaggery powder", { delay: 50 }); await h.type("#aQty", "200", { delay: 80 }); await h.click("#aOpen", { after: 1300 }); await h.click("#ac-AU-002", { after: 2200 }); } },
  ],
};
