import { titleCard } from "./lib.mjs";
import { BASE, fresh, nav } from "./common.mjs";
export default {
  id: "c06-production", url: BASE, setup: (p) => fresh(p, "dashboard"),
  steps: [
    { say: "Tutorial six. Production. At the end of each day, log how many packets were made, dispatched and found defective. The console compares it with the target of six hundred packets.",
      do: (h) => h.title(titleCard(6, "Log production", "Record each day's packets, compare with the target, and read the recipes", ["Log a day", "Target check", "Recent days", "Catalog", "Recipes"])) },
    { cap: "Open <b>Production</b>", say: "Open production. The target is six hundred packets a day: one hundred of each of the six cookies.",
      do: async (h) => { await h.title(null); await nav(h, "production"); await h.point(".grid.g2 .card:first-child", { ms: 1500 }); await h.unring(); } },
    { cap: "Fill in the day: <b>date · made · dispatched · defective</b>", say: "The date is today. Enter the packets made, six hundred and four. Packets dispatched, five hundred and ninety. And defective packets, three.",
      do: async (h) => { await h.point("#pDate", { ms: 700 }); await h.type("#pActual", "604", { delay: 120 }); await h.type("#pDisp", "590", { delay: 120 }); await h.type("#pDef", "3", { delay: 120 }); } },
    { cap: "<b>Save day</b>", say: "Press save day. The day appears in recent days, with the difference from the target.",
      do: async (h) => { await h.click("#pSave", { after: 1500 }); await h.point(".grid.g2 .card:nth-child(2)", { ms: 2000 }); await h.unring(); } },
    { cap: "A day below target is marked <b>short</b>", say: "Yesterday, five hundred and eighty eight packets were made. That is twelve short of the target, so it is marked short. Saving the same date again replaces that day's numbers.",
      do: async (h) => { await h.point(".grid.g2 .card:nth-child(2) tr:last-child", { ms: 2600 }); await h.unring(); } },
    { cap: "<b>Catalog and recipes</b>: the six cookies", say: "Below is the catalog: each cookie's pack, price, shelf life, daily target and allergens. These come straight from the owners' approved data.",
      do: async (h) => { await h.scroll("#page", 500); await h.wait(2200); } },
    { cap: "<b>Recipe</b> shows the master recipe per 10 kg batch", say: "Press recipe to see the master recipe for a ten kilogram dough batch. Here, the mango millet cookie. Close shuts it. Next, tutorial seven: vendors and the live auction.",
      do: async (h) => { await h.click('[data-recipe="SKU-004"]', { after: 3000 }); await h.click("#dClose", { after: 800 }); } },
  ],
};
