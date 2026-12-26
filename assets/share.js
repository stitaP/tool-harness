/** "Builds on what it already made": real parts that moved from one finished project into the next, each with its notes.
 *  Taken from the "adapted from" lines in the two projects' own code. Runs only while on screen. */
import { still } from "./life.js";
const INTO = [
  ["A restaurant app", "Parts it took from the cookie shop", [["Sign-in and staff roles", "Cookie shop", "Now opens the right app for each job"], ["UPI payments", "Cookie shop", "Now pays restaurant bills"], ["Owner's dashboard", "Cookie shop", "Now shows live table sales"], ["Delivery tracking", "Cookie shop", "Now follows the rider"], ["Daily accounts", "Cookie shop", "Now closes the restaurant's day"]]],
  ["A how-to guide maker", "Parts it took from the spreadsheet and the restaurant app", [["Sign-in", "Spreadsheet", "Same safe login, new app"], ["Limit on wrong passwords", "Spreadsheet", "Slows down password guessing"], ["Read-only access", "Spreadsheet", "Viewers can look, not change"], ["Offline notice", "Spreadsheet", "Tells you when the network drops"], ["Live updates", "Restaurant app", "Screens refresh on their own"]]],
];
export function share(box) {
  const pick = box.querySelector(".weak"), list = box.querySelector("ol"); let at = 0, timer = 0, seen = false;
  const open = (i) => { at = i; [...pick.children].forEach((b, k) => b.setAttribute("aria-pressed", k === i)); list.setAttribute("aria-label", `Parts ${INTO[i][0]} took from earlier projects`);
    list.replaceChildren(...INTO[i][2].map(([part, from, now], n) => { const li = document.createElement("li"); li.style.setProperty("--n", n); li.innerHTML = '<span class="from"></span><i aria-hidden="true"></i><span class="to"><b></b><em></em></span>'; li.firstChild.textContent = from; li.querySelector("b").textContent = part; li.querySelector("em").textContent = now; return li; })); };
  const wait = (ms) => { clearTimeout(timer); if (seen && !still()) timer = setTimeout(() => { open((at + 1) % INTO.length); wait(8500); }, ms); };
  pick.replaceChildren(...INTO.map(([name, what], i) => Object.assign(document.createElement("button"), { type: "button", textContent: name, title: what, onclick: () => { open(i); wait(12000); } })));
  open(0); document.addEventListener("stillness", () => wait(4000));
  new IntersectionObserver((e) => { const now = e[e.length - 1].isIntersecting; if (now && !seen) open(at); seen = now; wait(8500); }, { threshold: 0.3 }).observe(box);
}
