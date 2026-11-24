import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c10-owner-settings", url: BASE, setup: (p) => fresh(p, "dashboard"), onDialog: () => "accept",
  steps: [
    { say: "Tutorial ten. Owner settings. This is where the owners give the details that only they have: the company's U P I I D, and the facts that turn the console from sample data into the real business.",
      do: (h) => h.title(titleCard(10, "Owner settings", "The company UPI ID, legal details, the go-live checklist, owner inputs and sample data", ["UPI ID", "Legal details", "Go-live checklist", "Owner inputs", "Reset sample data"])) },
    { cap: "Open <b>Settings</b> · <b>Company UPI ID</b>", say: "Open settings. The company U P I I D is where customer payments go. Today it is a sample, not a real account.",
      do: async (h) => { await h.title(null); await nav(h, "settings"); await h.point(".grid.g2 .card:first-child", { ms: 1800 }); await h.unring(); } },
    { cap: "A UPI ID looks like <b>name@bank</b>", say: "Enter the merchant U P I I D from the bank. If it is not in the form name at bank, the console refuses it.",
      do: async (h) => { await h.type("#sVpa", "oat and ember", { delay: 60 }); await h.click("#sVpaSave", { after: 1600 }); await h.type("#sVpa", "", { clear: true }); } },
    { cap: "<b>Save UPI ID</b>: new payment links use it at once", say: "With a correct I D, press save U P I I D. New payment links use it at once. In this tutorial we only point at the button, because the real I D must come from the owners' bank.",
      do: async (h) => { await h.point("#sVpaSave", { ms: 1800 }); await h.unring(); } },
    { cap: "<b>Legal details</b>: GSTIN and FSSAI stay <b>pending</b>", say: "Legal details. The G S T I N and the F S S A I licence stay pending until the owners confirm them. The console never prints a pending number on labels, invoices or the website. The organic claim waits for the supplier's certificate.",
      do: async (h) => { await h.point(".grid.g2 .card:nth-child(2)", { ms: 3000 }); await h.unring(); } },
    { cap: "<b>Going live with payments</b>", say: "The go live checklist shows what must be done before real payments: the bank's confirmation, the merchant U P I I D, reconciliation, refunds, and the owners' approval to deploy.",
      do: async (h) => { await h.scroll("#page", 380); await h.wait(2400); } },
    { cap: "<b>Inputs the owners still need to give</b>", say: "This list collects every input only the owners can give: vendor pickup windows, the vans, geofence locations, drivers' phones, where alerts go, and which small model runs the chat.",
      do: async (h) => { await h.scroll("#page", 420); await h.wait(2600); } },
    { cap: "<b>Reset sample data</b> (asks first)", say: "Reset sample data puts the sample data back, for practice or a fresh demo. It asks you to confirm first. That is the end of the series. Thank you for watching the Oat and Ember console tutorials.",
      do: async (h) => { await h.click("#sReset", { after: 2600 }); } },
  ],
};
