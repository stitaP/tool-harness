import { enliven } from "./flow.js";
import { meadow, scene, setStill, still, vine } from "./life.js";
// one switch stops every moving picture, and the browser remembers it
{ const KEY = "stitap-still", b = document.getElementById("still"), name = () => { b.textContent = document.documentElement.hasAttribute("data-still") ? "Start the motion" : "Stop the motion"; };
  let kept = false; try { kept = localStorage.getItem(KEY) === "1"; } catch { /* private window */ } if (kept) setStill(true);
  b.hidden = matchMedia("(prefers-reduced-motion: reduce)").matches; name(); b.onclick = () => { const v = !still(); setStill(v); name(); try { v ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch { /* private window */ } }; }
// the documentation menu folds away on a phone
const menu = document.getElementById("menu"), narrow = matchMedia("(max-width:58rem)"); export const fold = () => { if (menu) menu.open = !narrow.matches; }; narrow.addEventListener("change", fold); fold();
for (const pre of document.querySelectorAll("main pre")) addCopy(pre);
export function addCopy(pre) {
  const b = document.createElement("button"); b.className = "copy"; b.type = "button"; b.textContent = "Copy";
  b.onclick = async () => { try { await navigator.clipboard.writeText(pre.querySelector("code").textContent); b.textContent = "Copied"; b.classList.add("ok"); } catch { b.textContent = "Select and copy"; } setTimeout(() => { b.textContent = "Copy"; b.classList.remove("ok"); }, 1600); };
  pre.append(b);
}
const page = document.querySelector("main .doc"); if (page) { enliven(page); vine(page); }
for (const c of document.querySelectorAll("canvas[data-scene]")) {
  const cap = c.parentElement.querySelector(".cap span"), rest = cap?.textContent;
  scene(c, c.dataset.scene, { note: (t) => { if (cap && cap.textContent !== (t ?? rest)) cap.textContent = t ?? rest; } });
}
meadow(document.getElementById("meadow"));
