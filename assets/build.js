/** The browser window beside the sample job: the page that is being made, at each of its six stages. stage(n) shows the page after n finished steps. */
const POT = '<path d="M14 30h20l-3 15H17Z" fill="var(--fall-2)"/><path d="M12 27h24v5H12Z" fill="var(--fall-3)"/>';
const ART = [
  `<svg viewBox="0 0 48 48">${POT}<path d="M24 28C22 18 12 16 8 8c10 0 16 8 16 20M24 28c0-12 6-18 16-20-2 9-14 10-16 20" fill="var(--leaf-1)"/><path d="M24 28C20 18 21 8 24 2c4 7 4 17 0 26" fill="var(--leaf-2)"/></svg>`,
  `<svg viewBox="0 0 48 48">${POT}<path d="M18 28V11a6 6 0 0 1 12 0v17Z" fill="var(--leaf-1)"/><path d="M18 22h-4a4 4 0 0 1-4-4v-3M30 19h4a4 4 0 0 0 4-4v-2" fill="none" stroke="var(--leaf-1)" stroke-width="5" stroke-linecap="round"/></svg>`,
  `<svg viewBox="0 0 48 48">${POT}<path d="M24 28V14" stroke="var(--leaf-1)" stroke-width="3"/><path d="M24 28c-7-1-9-6-9-11 6 1 9 5 9 11M24 28c7-1 9-6 9-11-6 1-9 5-9 11" fill="var(--leaf-2)"/><path d="M16 3l4 4 4-5 4 5 4-4c1 8-2 13-8 13S15 11 16 3" fill="var(--bloom)"/></svg>`,
];
const TICK = '<i class="tick"><svg viewBox="0 0 16 16"><path d="M3 8.500l3.200 3.200L13 4.800" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/></svg></i>';
const HAND = '<svg class="ptr" viewBox="0 0 20 24"><path d="M2 1.500v17l4.300-4 3 7 3.200-1.400-3-6.800H16Z" fill="var(--ink)" stroke="var(--bg)" stroke-width="1.600"/></svg>';
const part = (cls, plan, html) => `<div class="pt ${cls}" data-plan="${plan}"><div class="in">${html}</div>${TICK}</div>`;
const press = (text, bad, good) => `<span class="press"><b>${text}</b>${HAND}<em class="bad">${bad}</em><em class="good">${good}</em></span>`;
const SITES = {
  shop: { url: "little-leaf.example", page: part("nav", "Name and menu", "<b>Little Leaf</b><span>Plants</span><span>Pots</span><span>Cart (2)</span>") + part("goods", "Three products", [["Fern", "$14"], ["Cactus", "$9"], ["Tulip", "$12"]].map(([n, p], i) => `<div class="item">${ART[i]}<b>${n}</b><span>${p}</span></div>`).join("")) + part("pay", "Cart and payment", `<span>Fern and cactus<br><b>Total $23</b></span>${press("Pay", "Nothing happens", "Payment received")}`),
    say: ["An empty page, waiting for your idea", "The plan: what goes where", "The products and the cart are in", "The test presses Pay and nothing happens", "Pay works now", "Every part is checked again", "Saved. The shop is ready to open"] },
  form: { url: "oakstreet-dental.example/contact", page: part("nav", "Name and menu", "<b>Oak Street Dental</b><span>Team</span><span>Hours</span><span>Contact</span>") + part("fields", "Name, email and message", '<label>Name<u>Priya</u></label><label>Email<u>priya@example.com</u></label><label class="wide">Message<u>Can I come in on Friday morning?</u></label>') + part("pay", "Send and a thank-you note", `<span>We answer<br>within one day</span>${press("Send", "No message arrived", "Thank you! Message sent")}`),
    say: ["An empty page, waiting for your idea", "The plan: what goes where", "The form and the thank-you note are in", "The test sends a message and it never arrives", "The message arrives now", "Every part of the site is checked again", "Saved. The form is ready to use"] },
  report: { url: "reports/sales-january-to-june", page: part("nav", "Title and dates", "<b>Sales report</b><span>January to June</span>") + part("bars", "One bar for each month", [["Jan", 70], ["Feb", 82], ["Mar", 86], ["Apr", 78], ["May", 90], ["Jun", 92]].map(([m, v]) => `<div class="bar${m === "Mar" ? " mar" : ""}"><span>${v}</span><i style="--h:${v}%"></i><b>${m}</b></div>`).join("")) + part("pay", "Total", '<span>Orders in six months<br><b class="sum"><s>412</s><q>498</q></b></span><span class="press"><em class="bad">March is missing</em><em class="good">March added</em></span>'),
    say: ["An empty page, waiting for your idea", "The plan: what goes where", "The sales are read and the chart is drawn", "The test finds that March is missing", "March is in and the total is right", "The other reports are checked again", "Saved. The report is ready to share"] },
};
export function builder(box) {
  let site, now = -1;
  return {
    open(job) { site = SITES[job]; now = -1; box.innerHTML = `<div class="tabbar"><i></i><i></i><i></i><span>${site.url}</span></div><div class="sheet"><div class="blank"></div>${site.page}</div><p></p>`; this.stage(0); },
    stage(n) { if (n === now) return; now = n; box.className = `browser at${n} ${Array.from({ length: n }, (_, i) => `s${i + 1}`).join(" ")}`; box.querySelector("p").textContent = site.say[n]; box.setAttribute("aria-label", `The page being made. Stage ${n} of 6: ${site.say[n]}`); },
  };
}
