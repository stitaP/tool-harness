/** Real projects, piece by piece, for the documentation: one real screen for each finished part. Pick a project, then a step. */
const PROJECTS = {
  shop: { title: "A cookie shop", done: "The shop, the kitchen and the office run from one place.", steps: [
    ["19 Nov", "Product list and recipes", "Six cookies with their packs, prices and ingredients"], ["22 Nov", "Shop front and cart", "Customers fill a cart and see the delivery charge"], ["22 Nov", "Live auctions for suppliers", "Suppliers bid the price of flour down"],
    ["22 Nov", "Payment by QR code", "Each order gets its own code to scan and pay"], ["23 Nov", "Dashboard for the owner", "Orders, sales and stock on one screen"], ["24 Nov", "An app for customers", "Customers order cookies from their phone"]] },
  grid: { title: "A spreadsheet", back: 3, done: "Sheets, charts and answers in one place.", steps: [
    ["7 Dec", "The grid", "Rows, columns and typing, like any spreadsheet"], ["7 Dec", "Formulas", "The total adds itself up"], ["7 Dec", "Column charts", "Numbers become a chart on a dashboard"],
    ["7 Dec", "Scatter charts, sent back three times", "Not good enough three times. Fixed, tested and accepted"], ["7 Dec", "3D charts", "Turn the chart to see it from any side"], ["7 Dec", "Insights", "It finds what goes together in your numbers"]] },
  dine: { title: "A restaurant app", done: "Every person in the restaurant has their own screen.", steps: [
    ["26 Nov", "Bills for the cashier", "Open bills, ready to be paid"], ["27 Nov", "Payment by phone", "The guest scans a code to pay the bill"], ["27 Nov", "Table map for the waiter", "Which table is free, ordering or waiting"],
    ["27 Nov", "Stock room", "Deliveries, counts and waste"], ["28 Nov", "Ordering for guests", "Guests order from their own phone"], ["6 Dec", "Dashboard for the owner", "Sales, waiting times and prices, live"]] },
};
const NAMES = { shop: "A cookie shop", grid: "A spreadsheet", dine: "A restaurant app" };
const SHOT = new URL("./shots/", import.meta.url).href;
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export function projects(box) {
  let job = "shop", at = 0;
  const pick = el("div", { className: "pick" }), list = el("ol", { className: "parts" }), img = el("img", { width: 1200, height: 800 }), open = el("button", { className: "shotwin", type: "button", title: "Show it larger" }, img), cap = el("p", { className: "partcap" });
  cap.setAttribute("aria-live", "polite"); pick.setAttribute("role", "group"); pick.setAttribute("aria-label", "Choose a project");
  const bigImg = el("img", {}), bigCap = el("p", {}), big = el("dialog", { className: "zoom" }, bigImg, el("form", { method: "dialog" }, bigCap, el("button", { className: "btn", textContent: "Close" })));
  big.onclick = (e) => { if (e.target === big || e.target === bigImg) big.close(); }; open.onclick = () => { bigImg.src = img.src; bigImg.alt = img.alt; bigCap.textContent = cap.textContent; big.showModal(); };
  for (const [id, name] of Object.entries(NAMES)) pick.append(el("button", { type: "button", textContent: name, onclick: () => { job = id; at = 0; draw(); } }));
  function show(n) {
    at = n; const p = PROJECTS[job], [day, part, what] = p.steps[n]; img.src = `${SHOT}${job}-${n + 1}.webp`; img.alt = `${p.title}. ${part}`;
    cap.replaceChildren(el("b", { textContent: `Step ${n + 1} of 6, ${day}. ` }), `${what}.`);
    [...list.children].forEach((li, i) => { li.className = i <= n ? "ok" : ""; i === n ? li.firstChild.setAttribute("aria-current", "step") : li.firstChild.removeAttribute("aria-current"); });
  }
  function draw() { [...pick.children].forEach((b, i) => b.setAttribute("aria-pressed", Object.keys(NAMES)[i] === job)); list.replaceChildren(...PROJECTS[job].steps.map(([, part], i) => el("li", {}, el("button", { type: "button", textContent: part, onclick: () => show(i) })))); show(0); }
  box.className = "real"; box.append(el("h2", { id: "real-projects", textContent: "Three real projects, step by step" }), el("p", { textContent: "BuildBanyan built these. Pick a project, then click a step to see what the app looked like once that part was finished. The screens show demo data, and people helped along the way." }), pick, list, open, cap, big); draw();
}
