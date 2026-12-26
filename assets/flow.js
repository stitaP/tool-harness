/** Moving pictures for the guides: each one plays the guide's idea step by step. "!" marks a step that goes wrong.
 *  Steps are our own short wording, public like the guide titles; the guides themselves stay behind the sign-up. */
const I = {
  doc: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", chat: "M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5", check: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 12l3 3 5-6", cross: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 9l6 6M15 9l-6 6",
  cards: "M4 4h6v7H4zM14 4h6v7h-6zM4 14h6v6H4zM14 14h6v6h-6z", team: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 20c0-4 2-6 5-6s5 2 5 6M16 11a2.5 2.5 0 1 0 0-5M15 14c4 0 6 2 6 6", tool: "M14 7a4 4 0 0 1 5-4l-2 3 2 2 3-2a4 4 0 0 1-5 5L8 20l-4-4z", loop: "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5",
  find: "M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 15l6 6", chip: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4", lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3M12 15v2", screen: "M3 5h18v11H3zM9 20h6M12 16v4", chart: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6", save: "M12 3v12M7 10l5 5 5-5M4 20h16", hand: "M7 11V7M7 11a5 5 0 0 0 10 2V8M10 11V4M13 11V4M16 11V6", dial: "M4 7h10M18 7h2M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M4 17h2M10 17h10M6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0",
};
export const FLOWS = {
  "agent-runtime": ["chat:You say what you want", "tool:It runs commands and edits files", "hand:It asks before anything risky", "loop:It keeps going until the job is done", "save:You can undo its changes"],
  "project-builder": ["doc:You give it a design document", "cards:It plans the work as cards", "hand:You read the plan and approve", "tool:Workers build card by card", "!cross:A check fails, so the card goes back", "check:Done only when old and new checks pass"],
  swarm: ["team:Each model says what it is good at", "chat:A quick hello finds who is awake", "cards:The Manager hands out the cards", "tool:Up to 30 cards are built at once", "check:Every card passes the same checks"],
  "site-templates": ["find:Pick a ready-made site", "save:It fetches a version known to work", "dial:Add your name, colours and logo text", "doc:Fill in your pages or products", "screen:Your site is ready to publish"],
  hybrid: ["cards:Look at every card", "chip:Small, clear cards stay on your computer", "team:Hard ones go to a stronger model", "check:Both face the same checks", "chart:You pay only for the hard part"],
  "getting-started": ["save:Get the code", "find:Check your computer", "chip:Choose a model", "screen:Start the chat", "chat:Give it a first task"],
  "install-local": ["chip:Match a model to your computer", "save:Install what your system needs", "tool:Start everything with one command", "chart:It runs a speed test", "screen:The chat opens in your browser"],
  configuration: ["dial:Change a setting in the chat", "doc:It is saved in one settings file", "lock:Keys are kept in a separate file", "team:Make a profile for each job", "hand:An administrator can fix the rules"],
  troubleshooting: ["!cross:Something does not work", "find:Run the check and the doctor", "doc:Open the right log", "tool:Apply the matching fix", "check:Working again"],
  "llama-cpp": ["save:Install llama.cpp", "dial:Add one option to the command", "chip:It uses your graphics card", "chat:The same chat opens"],
  "run-models": ["save:BuildBanyan prepares itself", "chip:Load your GGUF file", "chat:Ask it something", "tool:Train an adapter on your data", "chart:Compare the results"],
  finetune: ["doc:Start with your manual", "chat:One agent writes questions and answers", "find:Another checks them against the page", "chip:Train a round", "!cross:Study what it still gets wrong", "loop:Repeat until it reaches your target"],
  "tool-store": ["chat:The agent needs a tool", "find:It searches the store", "hand:It asks if the tool sends or changes something", "tool:The tool does the work", "check:The agent gets the result"],
  "tool-library": ["chat:A question comes in", "chip:A small model picks the tool", "tool:The tool does the maths", "lock:Limits keep it safe", "check:You get an exact answer"],
  "tool-catalog": ["cards:Hundreds of tools, in groups", "find:Search for what you need", "doc:See what each tool asks for", "tool:Let the agent use it"],
  capabilities: ["cards:A new card arrives", "find:Finished work is searched first", "tool:Ready tools are offered to the worker", "!cross:A needless copy is noticed", "check:The new part can be used next time"],
  "goldfish-review": ["doc:Take a board, epic or card", "team:Reviewers read it with fresh eyes", "find:They list gaps, the worst first", "tool:Fixes are proposed", "check:Approved fixes go into the card"],
  "nlp-layer": ["screen:Open a picture or a page", "find:Read the words in it", "lock:Spot private details", "doc:Write a summary or a guide", "chip:All of it stays in your browser"],
  "agent-design-engine": ["screen:Start with a blank canvas", "cards:Add text, shapes and components", "dial:Line everything up", "save:Export code or a picture"],
  testing: ["tool:Change something", "loop:Run the suites", "chip:A pretend model plays its part", "check:Every tool is tried"],
  "project-overview": ["chat:You ask", "chip:A small model decides", "tool:Tested tools do the work", "lock:Your data stays with you"],
  "enterprise-use-cases": ["doc:Pick a business problem", "cards:See which tools solve it", "tool:Run them in order", "chart:Get the figures or the report"],
  "business-verticals-use-cases": ["chat:Ask in plain words", "find:The right calculator is found", "chart:It works out the numbers", "doc:You get a clear answer"],
  "microfinance-use-case": ["doc:Bring the notebook into the system", "chat:Record payments from messages", "find:See who has not paid", "team:Plan the day's collection route", "chart:Check the totals"],
  "deployment-architecture": ["cards:List what is needed", "find:Find the gaps", "dial:Plan for desktop, phone and web", "lock:Plan for failures"],
  "hermes-parity-plan": ["find:Compare with another agent", "cards:List what is missing", "tool:Build it in phases", "check:See what is done today"],
  "website-builder-plan": ["doc:Read the brief", "cards:Start from a template", "find:Look up the facts", "chip:The model fills in the pages", "check:Tools build and check them", "screen:Deliver the site"],
  "independence-review": ["find:List everything borrowed", "dial:Weigh each one", "tool:Write our own", "lock:Keep only what must stay"],
  roadmap: ["cards:Start from the full plan", "check:Mark what is built", "find:Show what is missing", "loop:Pick the next step"],
  "native-apps": ["cards:One shared app", "screen:Windows, macOS and Linux", "chip:Phones and the browser", "find:Honest limits of each"],
  "current-tab-extension": ["screen:Open any page you can see", "hand:Click the extension", "save:Capture it", "lock:Some things never leave the tab"],
  "self-hosted-capture-service": ["chat:Send a web address", "lock:Unsafe addresses are refused", "screen:The page opens on your server", "save:You get the picture back"],
  "web-store-listing": ["doc:Write the listing", "save:Pack the extension", "hand:Send it for review", "loop:Users get signed updates"],
};
const calm = { get matches() { return !globalThis.matchMedia || matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-still"); } };   // the tests load this file without a browser
/** Draws one guide's steps into box. again: start over after the end, or a function to call instead. */
export function flow(box, id, { onend } = {}) {
  const steps = FLOWS[id]; box.stopFlow?.(); if (!steps) { box.hidden = true; return; } box.hidden = false;
  box.classList.add("flow"); box.innerHTML = `<ol style="--n:${steps.length}">${steps.map((s) => { const [, bad, icon, text] = s.match(/^(!?)(\w+):(.*)$/); return `<li class="${bad ? "bad" : ""}"><button type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="${I[icon]}"/></svg><span>${text}</span></button></li>`; }).join("")}</ol><button type="button" class="again"></button>`;
  const items = [...box.querySelectorAll("li")], ctl = box.lastElementChild; let at = -1, timer = 0, seen = false, playing = !calm.matches;
  const paint = () => { items.forEach((li, i) => { li.classList.toggle("on", i <= at); li.classList.toggle("cur", i === at); }); box.style.setProperty("--f", items.length > 1 ? Math.max(0, at) / (items.length - 1) : 1); ctl.textContent = playing ? "Pause" : at >= items.length - 1 ? "Play again" : "Play"; };
  const next = () => { clearTimeout(timer); if (!playing || !seen) return; if (at >= items.length - 1) { if (onend) return onend(); playing = false; return paint(); } at++; paint(); timer = setTimeout(next, at === items.length - 1 ? 2600 : 1700); };
  items.forEach((li, i) => { li.firstChild.onclick = () => { playing = false; clearTimeout(timer); at = i; paint(); box.dispatchEvent(new Event("hold")); }; });
  ctl.onclick = () => { playing = !playing; if (playing && at >= items.length - 1) at = -1; paint(); if (playing) next(); else { clearTimeout(timer); box.dispatchEvent(new Event("hold")); } };
  const io = new IntersectionObserver((e) => { const was = seen; seen = e[e.length - 1].isIntersecting; if (seen && !was) { clearTimeout(timer); timer = setTimeout(next, 350); } }, { threshold: 0.3 });
  if (calm.matches) at = items.length - 1; paint(); io.observe(box); const quiet = () => { if (calm.matches) { playing = false; clearTimeout(timer); at = items.length - 1; paint(); } }; document.addEventListener("stillness", quiet); box.stopFlow = () => { clearTimeout(timer); io.disconnect(); document.removeEventListener("stillness", quiet); };
}
/** Headings put out a leaf and commands appear line by line when the reader gets to them. onsection(n) counts the headings reached. */
export function enliven(doc, onsection) {
  const heads = [...doc.querySelectorAll("h2")], reached = new Set();
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting || e.boundingClientRect.top < 0) { io.unobserve(e.target); e.target.classList.add("in"); if (e.target.tagName === "H2") { heads.slice(0, heads.indexOf(e.target) + 1).forEach((h) => { h.classList.add("in"); reached.add(h); }); onsection?.(reached.size, heads.length); } } }, { rootMargin: "0px 0px -5% 0px" });
  heads.forEach((h) => { h.classList.add("sprouts"); io.observe(h); });
  if (!calm.matches) for (const c of doc.querySelectorAll("pre>code")) {
    const lines = c.textContent.replace(/\n$/, "").split("\n"); if (c.children.length || lines.length > 14 || /[│┌└─]/.test(c.textContent)) continue;   // drawings and long files stay as they are
    c.replaceChildren(...lines.flatMap((l, i) => { const s = document.createElement("span"); s.className = "ln"; s.style.setProperty("--i", i); s.textContent = l; return i ? ["\n", s] : [s]; })); c.parentElement.classList.add("typed"); io.observe(c.parentElement);
  }
  onsection?.(0, heads.length); return () => io.disconnect();
}
