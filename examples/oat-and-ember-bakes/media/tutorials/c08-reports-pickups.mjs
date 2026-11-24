import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
import { writeFileSync } from "node:fs";
const PDF = new URL("./out/jaggery-JG-11.pdf", import.meta.url).pathname;
writeFileSync(PDF, "%PDF-1.4\n% sample lab report for the tutorial\n");
export default {
  id: "c08-lab-reports-and-pickups", url: BASE, setup: (p) => fresh(p, "dashboard"), onDialog: () => "accept",
  steps: [
    { say: "Tutorial eight. Lab reports and pickups. Every batch of raw material needs a lab test report. Then the goods are collected by our electric van, or brought by the vendor.",
      do: (h) => h.title(titleCard(8, "Lab reports and pickups", "Upload and review test reports, book pickups, and follow vendor deliveries", ["Upload a report", "Accept or reject", "Book a pickup", "Assign a van", "Vendor transport"])) },
    { cap: "Open <b>Lab reports</b> · fill in the report details", say: "Open lab reports. Choose the vendor. Enter the raw material, the batch number, the lab, and the report date.",
      do: async (h) => { await h.title(null); await nav(h, "reports"); await h.select("#rV", "V-003"); await h.type("#rMat", "Jaggery powder", { delay: 45 }); await h.type("#rBatch", "JG-11", { delay: 70 }); await h.type("#rLab", "NABL lab (sample)", { delay: 40 }); await h.click("#rDate", { after: 200 }); await h.page.fill("#rDate", "2026-11-18"); } },
    { cap: "Enter the <b>results</b>, one per line, and <b>choose the file</b>", say: "Type each result on its own line, the test, a colon, and the value. Then choose the report file: a P D F, J P G or P N G, up to ten megabytes.",
      do: async (h) => { await h.type("#rRes", "moisture: 2.1%\nsulphur dioxide: not detected", { delay: 30 }); await h.point("#rFile", { ms: 900 }); await h.page.setInputFiles("#rFile", PDF); await h.wait(700); } },
    { cap: "<b>Upload report</b> → it waits for review", say: "Press upload report. The console checks the file's fingerprint, so the same report cannot be uploaded twice. The report now waits for review.",
      do: async (h) => { await h.click("#rUp", { after: 1600 }); await h.scroll("#page", 500); } },
    { cap: "<b>Accept</b> · or <b>Reject</b> with a note for the vendor", say: "The quality team reviews it. Reject needs a note telling the vendor why. This report is fine, so we press accept. Reports older than one hundred and eighty days must be renewed.",
      do: async (h) => { await h.point('[id^="rr-TR-00002"]', { ms: 1300 }); await h.click("#ra-TR-00002", { after: 1500 }); } },
    { cap: "Open <b>Pickups</b> · <b>Book a pickup</b>", say: "Open pickups. To book one, choose the vendor, the purchase order, the weight, the pickup area, the date and the time window.",
      do: async (h) => { await nav(h, "pickups"); await h.select("#puV", { index: 1 }); await h.type("#puPO", "PO-0010", { delay: 60 }); await h.type("#puKg", "180", { delay: 80 }); await h.select("#puPin", "530047"); } },
    { cap: "How it comes: <b>Our EV collects it</b> → <b>Book pickup</b>", say: "Choose how it comes. Our E V collects it. Press book pickup. It joins the list collected by our E Vs.",
      do: async (h) => { await h.point("#puMode", { ms: 800 }); await h.click("#puBook", { after: 1500 }); } },
    { cap: "<b>Assign van</b> → <b>Collected</b> · <b>Cancel</b>", say: "Pick a van and press assign van. When the driver has the goods, press collected. Cancel removes a pickup, after you confirm.",
      do: async (h) => { await h.select("#pv-PU-0003", "EV-02"); await h.click("#pa-PU-0003", { after: 1200 }); await h.click("#pc-PU-0003", { after: 1300 }); } },
    { cap: "<b>Vendor brings it</b>: follow each step", say: "When the vendor brings the goods in their own vehicle, follow each step. Mark dispatched, then in transit, then delivered. Delivered also marks the pickup as collected.",
      do: async (h) => { await h.scroll("#page", 600); await h.click("#tv-PU-0002-dispatched", { after: 1200 }); await h.click("#tv-PU-0002-in_transit", { after: 1200 }); await h.click("#tv-PU-0002-delivered", { after: 1500 }); } },
    { cap: "Company-EV pickups become <b>route stops</b>", say: "Pickups collected by our vans become stops on that day's route. That is tutorial nine: fleet and routes, and the C R M.",
      do: async (h) => { await h.scroll("#page", -600); await h.point(".card:nth-child(2) .small.muted", { ms: 2000 }); await h.unring(); } },
  ],
};
