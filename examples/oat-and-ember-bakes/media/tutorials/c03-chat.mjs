import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
const send = async (h, text) => { await h.type("#chatIn", text, { delay: 38 }); await h.click("#chatSend", { after: 1500 }); };
export default {
  id: "c03-chat-orders", url: BASE, setup: (p) => fresh(p, "dashboard"),
  steps: [
    { say: "Tutorial three. Chat orders. Customers order and ask for refunds by chat. The assistant collects the details and records the order. It never sets prices and never moves money.",
      do: (h) => h.title(titleCard(3, "Take orders and refunds by chat", "How the chat assistant records an order, and how a refund request reaches a person", ["Chat", "Tool calls", "Order from chat", "Refund request", "New conversation"])) },
    { cap: "Open <b>Chat orders</b>", say: "Open chat orders. On the left is the customer chat. On the right, what the chat starts. The blue note explains that the owners' chosen small open source model plugs in here.",
      do: async (h) => { await h.title(null); await nav(h, "chat"); await h.point(".note.info", { ms: 1800 }); await h.unring(); } },
    { cap: "Type as a customer, then <b>Send</b>", say: "We type as a customer would. I want three packs of ragi chocolate delivered to five three zero zero one seven. The assistant asks for the missing details: the name and mobile number.",
      do: (h) => send(h, "I want 3 packs of ragi chocolate delivered to 530017") },
    { cap: "Reply with the name and mobile", say: "The customer answers with their name and number.",
      do: (h) => send(h, "My name is Lakshmi, 9876543210") },
    { cap: "The dark line is the <b>tool call</b> · the reply confirms the order", say: "The dark line is the tool call, capture order, with every field. The server checks each one. The reply confirms the order number and the price, taken from the catalog, and asks the customer to pay by U P I.",
      do: async (h) => { await h.point(".msg.tool", { ms: 2200 }); await h.point(".msg.bot:last-child", { ms: 1600 }); await h.unring(); } },
    { cap: "<b>Show tool calls</b> turns the technical lines on or off", say: "Untick show tool calls to see the chat exactly as the customer sees it. Tick it again to see the tool calls.",
      do: async (h) => { await h.click("#showTools", { after: 1200 }); await h.click("#showTools", { after: 900 }); } },
    { cap: "<b>Open the order</b> it created", say: "Open the order takes you to the new order, with its U P I QR code, like any shop order. The customer's number also becomes a lead in the C R M.",
      do: async (h) => { await h.click("#openLast", { after: 2200 }); await h.click("#dClose", { after: 900 }); await nav(h, "chat"); } },
    { cap: "<b>New conversation</b> · the <b>chips</b> fill in example messages", say: "New conversation starts a fresh chat. The grey chips fill in example messages, if you want to try the assistant quickly.",
      do: async (h) => { await h.click("#chatNew", { after: 1000 }); await h.point(".chips", { ms: 1400 }); await h.unring(); } },
    { cap: "A <b>refund request</b> from the chat", say: "Now a refund. The customer gives the order number of a paid order and says what went wrong. The assistant calls capture refund. The request is recorded, but no money moves until a person approves it, in the refunds screen.",
      do: async (h) => { await send(h, "I want a refund for WEB-00002, the pack was broken"); await h.wait(600); } },
  ],
};
