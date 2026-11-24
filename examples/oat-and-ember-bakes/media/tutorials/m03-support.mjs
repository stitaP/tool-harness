import { titleCard } from "./lib.mjs";
import { MB, demoSignIn, tabTo } from "./mcommon.mjs";
const S = "Oat & Ember Team app", N = 7;
export default {
  id: "m03-customer-support-team-app", url: `${MB}/m/?frame`, setup: (p) => demoSignIn(p, "support"),
  steps: [
    { say: "The customer support app. Support answers customers by ticket and chat, finds orders, gives customers their delivery code, and sends refund requests to finance.",
      do: (h) => h.title(titleCard(3, "Customer support", "Tickets, the chat assistant, order lookups and refund requests", ["Tickets", "Reply and resolve", "Chat", "Find an order", "Refund request"], S, N)) },
    { cap: "<b>Tickets</b>: red = first reply overdue (4 hours)", say: "The tickets tab. Each ticket shows the subject, the customer and the channel. A red badge means the first reply is overdue. Every ticket needs a first reply within four hours.",
      do: async (h) => { await h.title(null); await h.wait(600); await h.point(".item", { ms: 2200 }); await h.unring(); } },
    { cap: "Open a ticket → <b>Assign to me</b>", say: "Tap a ticket to open it, then assign to me, so the team knows you have it.",
      do: async (h) => { await h.click('[data-t="T-00001"]', { after: 1000 }); await h.click("#tkA", { after: 1300 }); } },
    { cap: "<b>Send reply</b>", say: "Write the reply, and press send reply. The reply is kept on the ticket.",
      do: async (h) => { await h.type("#tkR", "Your order WEB-00002 is out for delivery today. Sorry for the wait!", { delay: 22 }); await h.click("#tkS", { after: 1400 }); } },
    { cap: "<b>Resolve</b> needs a note · <b>Reopen</b> if it comes back", say: "When it is sorted, write a resolution note, and press resolve. If the customer comes back, reopen it.",
      do: async (h) => { await h.scroll("#sheet .sheetin", 400); await h.type("#tkN", "Customer informed of delivery", { delay: 30 }); await h.click("#tkV", { after: 1500 }); } },
    { cap: "<b>＋ New ticket</b> for a phone call or walk-in", say: "New ticket records a phone call, an email or a walk in: the customer, phone, subject, channel, and the order number if there is one.",
      do: async (h) => { await h.click("#tNew", { after: 900 }); await h.type("#tC", "Kavya (sample)", { delay: 45 }); await h.type("#tS", "Need 20 boxes for a wedding", { delay: 30 }); await h.click("#tGo", { after: 1400 }); } },
    { cap: "<b>Chat</b>: test the order and refund assistant", say: "The chat tab lets you test the assistant exactly as a customer would.",
      do: async (h) => { await tabTo(h, "chat"); await h.type("#cIn", "I want 2 packs of mango millet cookies, I will pick up", { delay: 25 }); await h.click("#cGo", { after: 1500 }); } },
    { cap: "<b>Orders</b>: search, then tap for the <b>delivery code</b>", say: "The orders tab finds any order by number, name or phone. Tap it to see the payment, the delivery status, and the four digit delivery code to give the customer. The driver asks for this code at the door.",
      do: async (h) => { await tabTo(h, "orders"); await h.type("#qO", "Ravi", { delay: 90 }); await h.click("[data-ord]", { after: 2200 }); } },
    { cap: "<b>Request refund</b> → finance approves", say: "For a paid order, write the reason and press request refund. Finance approves every refund before any money goes back. Next: the finance team app.",
      do: async (h) => { await h.type("#rfR", "Two cookies broken in the pack", { delay: 30 }); await h.click("#rfG", { after: 1600 }); } },
  ],
};
