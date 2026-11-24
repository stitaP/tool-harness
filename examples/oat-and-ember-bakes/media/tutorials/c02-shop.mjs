import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c02-shop-front-and-checkout", url: BASE, setup: (p) => fresh(p, "dashboard"),
  steps: [
    { say: "Tutorial two. The shop front. This is what customers see. We search for cookies, use the filters, fill a cart, check out, and get the U P I payment link and QR code.",
      do: (h) => h.title(titleCard(2, "Shop front and checkout", "Search, filter, fill the cart, check out and collect payment by UPI", ["Search", "Filters", "Cart", "Free delivery", "Checkout", "UPI QR code"])) },
    { cap: "Open <b>Shop front</b> from the menu", say: "Open shop front from the menu. Each cookie card shows its picture, its millets, eggless, the pack size, shelf life, allergens and price.",
      do: async (h) => { await h.title(null); await nav(h, "shop"); await h.point("#prod-SKU-001", { ms: 2200 }); await h.unring(); } },
    { cap: "<b>Search</b> by name or grain, then press <b>Search</b>", say: "Type in the search box and press search. Searching ragi finds the ragi chocolate cookie. The search understands grains, so millet finds all three millet cookies.",
      do: async (h) => { await h.type("#shopSearch", "ragi", { delay: 110 }); await h.click("#shopGo", { after: 1400 }); await h.type("#shopSearch", "millet", { clear: true, delay: 110 }); await h.click("#shopGo", { after: 1400 }); } },
    { cap: "Filters: <b>Millet only · Eggless · price</b> · <b>Clear</b> resets", say: "Filters narrow it further. Here we limit the price to two hundred and fifteen rupees, and only the mango and butterscotch millet cookies remain. Clear brings all six back.",
      do: async (h) => { await h.select("#fMax", "215"); await h.click("#shopGo", { after: 1500 }); await h.click("#shopClear", { after: 1300 }); } },
    { cap: "Set the quantity with <b>− / +</b>, then <b>Add to cart</b>", say: "Use the plus and minus buttons to set how many packs, then add to cart. We add two packs of ragi chocolate.",
      do: async (h) => { await h.click('[data-plus="SKU-001"]', { after: 500 }); await h.click("#add-SKU-001", { after: 1300 }); } },
    { cap: "The cart shows how much more is needed for <b>free delivery</b>", say: "The cart adds up the order. Delivery is free above five hundred and ninety nine rupees. Below that it costs sixty rupees, and the cart shows how much more is needed for free delivery.",
      do: async (h) => { await h.point("#freeHint", { ms: 2600 }); await h.unring(); } },
    { cap: "Add more → <b>free delivery</b> · <b>✕</b> removes a line", say: "We add a box of Delight Chocoflow. Now the total is above the limit, and delivery becomes free. The cross on a line removes it from the cart.",
      do: async (h) => { await h.scroll("#page", 500); await h.click("#add-SKU-003", { after: 1300 }); await h.scroll("#page", -800); await h.point("#shipFee", { ms: 1500 }); await h.point('[data-rm="SKU-003"]', { ms: 1200 }); await h.unring(); } },
    { cap: "Checkout: <b>name · mobile · delivery or pickup · pincode</b>", say: "To check out, enter the customer's name and mobile number. Choose delivery or pickup at the kitchen, and the pincode for delivery.",
      do: async (h) => { await h.type("#coName", "Anitha", { delay: 80 }); await h.type("#coPhone", "9123456780", { delay: 70 }); await h.point("#coFul", { ms: 700 }); await h.type("#coPin", "530016", { delay: 90 }); } },
    { cap: "<b>Place order and get UPI link</b>", say: "Press place order. The console creates the order, and a U P I payment for the exact amount, with a reference that has a check digit.",
      do: async (h) => { await h.click("#placeOrder", { after: 1800 }); } },
    { cap: "The order: <b>UPI QR code · reference · Copy payment link</b>", say: "The order opens on the right. The customer scans this QR code with any U P I app, or you send them the payment link with copy payment link. The money goes straight to the company's bank account. No gateway, no gateway fee.",
      do: async (h) => { await h.point("#qr", { ms: 2200 }); await h.click("#copyLink", { after: 1200 }); } },
    { cap: "<b>Mark paid by hand</b> if the customer shows the payment", say: "If the customer shows you the payment in their U P I app, enter the twelve digit U T R and mark it paid. Otherwise, the bank statement match in tutorial four marks it for you. Close shuts the panel.",
      do: async (h) => { await h.point("#utrIn", { ms: 1800 }); await h.click("#dClose", { after: 900 }); } },
  ],
};
