/** "Tools for what a model gets wrong": six real slips by agents, the tool that caught each one, and how it ended.
 *  The cases and counts come from the agents' own records of six projects (75,617 tool calls, counted 26 December 2026). Runs only while on screen. */
import { still } from "./life.js";
const CASES = [   // [the slip, the job, what the agent did, the tool, what happened]
  ["Wipes out good work", "Add phone payments to the restaurant app.", "It rewrote the payment file. 198 lines shrank to 91.", "File guard compares old and new before saving", "Stopped, and the old code stayed. It caught 549 rewrites like this."],
  ["Fakes a test", "Share a spreadsheet with a link.", "It wrote a test that passes no matter what.", "Test check reads the test itself", "Refused. The real test now makes 20 checks. It caught 54 fakes."],
  ["Never gets started", "Build the spreadsheet screen.", "It read file after file. 17 steps, and nothing written.", "Step counter switches reading off", "It has to write before it may read again. 366 work sessions needed this push."],
  ["Takes a risky step", "Restart the how-to guide app.", "It tried to stop every server with that name, other projects' too.", "Safety check reads each command first", "Blocked. It may stop only what it started. 109 risky commands were stopped."],
  ["Breaks the code", "Add sign-in to the restaurant app.", "It added a line that was already there, which breaks the file.", "Code check tries the edit before saving", "Not saved, so the working file stayed. It caught 36 broken edits."],
  ["Says “done” too soon", "Build the scatter chart.", "It said the chart was finished.", "Test runner checks the chart", "Tests failed, so it went back and passed on a later try. Agents ran tests about 6,500 times."],
];
export function tools(box) {
  const pick = box.querySelector(".weak"), list = box.querySelector("ol"); let at = 0, timer = 0, seen = false;
  pick.replaceChildren(...CASES.map(([name], i) => Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => { open(i); wait(9000); } })));
  const open = (i) => {
    at = i; const [, ask, alone, tool, end] = CASES[i];
    [...pick.children].forEach((b, k) => b.setAttribute("aria-pressed", k === i));
    list.replaceChildren(...[["ask", "The job", ask], ["alone", "What the agent did", alone], ["tool", "The tool that stepped in", tool], ["end", "What happened", end]].map(([cls, label, text]) => { const li = document.createElement("li"), b = document.createElement("b"), s = document.createElement("span"); li.className = cls; b.textContent = label; s.textContent = text; li.append(b, s); return li; }));
  };
  const wait = (ms) => { clearTimeout(timer); if (seen && !still()) timer = setTimeout(() => { open((at + 1) % CASES.length); wait(6500); }, ms); };
  box.addEventListener("pointerenter", () => clearTimeout(timer)); box.addEventListener("pointerleave", () => wait(4000));
  open(0); document.addEventListener("stillness", () => wait(4000));
  new IntersectionObserver((e) => { const now = e[e.length - 1].isIntersecting; if (now && !seen) open(at); seen = now; wait(6500); }, { threshold: 0.3 }).observe(box);
}
