#!/usr/bin/env node
/** Build the public site into website/dist:  node website/build.mjs   (add --test <api-origin> for the local test server) */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { esc, render } from "./md.mjs";
import { guides } from "./guides.mjs";
import { site } from "./site.config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), OUT = process.env.SITE_OUT ?? join(HERE, "dist");
const testApi = process.argv.includes("--test") ? process.argv[process.argv.indexOf("--test") + 1] : undefined;
const fb = testApi ? { apiKey: "test-key", projectId: "test-project" } : site.firebase;
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const pages = readdirSync(join(HERE, "pages")).filter((f) => f.endsWith(".md")).map((f) => {
  const [, fm, body] = readFileSync(join(HERE, "pages", f), "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  return { file: f.replace(".md", ".html"), body, ...Object.fromEntries(fm.split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])) };
});
const GITHUB = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';
const order = ["install", "getting-started", "api-keys", "github-builds", "workshop", "playground", "run-gguf", "fine-tune-lora", "ai-agent-swarm", "faq"];
const nav = order.map((o) => pages.find((p) => p.file === `${o}.html`));

const SPROUT = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 29V14" stroke="var(--leaf-3)" stroke-width="3" stroke-linecap="round"/><path class="lf a" d="M16 17C5 18 2 11 3 4c8 0 13 4 13 13Z" fill="var(--leaf-1)"/><path class="lf b" d="M16 14c0-7 5-11 13-11 0 8-4 12-13 11Z" fill="var(--leaf-2)"/></svg>`;
const LEAF = `<svg viewBox="0 0 34 26" aria-hidden="true"><path d="M0 21C5 4 18 0 34 3 31 20 17 27 0 21Z" fill="currentColor"/><path d="M0 21Q14 17 26 8" fill="none" stroke="var(--bg)" stroke-width="1.4" stroke-linecap="round" opacity=".7"/></svg>`;
function layout({ title, description, path, body, ld = [], index = true, up = "" }) {
  const url = `${site.url}/${path}`, full = title.includes(site.name) ? title : `${title} | ${site.name}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${url}">` : `<meta name="robots" content="noindex">`}
<meta property="og:type" content="website"><meta property="og:site_name" content="${site.name}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${site.url}/assets/social.png"><meta property="og:image:alt" content="BuildBanyan: a swarm of AI agents"><meta name="twitter:card" content="summary_large_image">
${site.googleVerification ? `<meta name="google-site-verification" content="${esc(site.googleVerification)}">` : ""}
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${up}assets/style.css">
${ld.map((x) => `<script type="application/ld+json">${json({ "@context": "https://schema.org", ...x })}</script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="${up || "./"}">${SPROUT}${site.name}</a>
<nav aria-label="Main"><a href="${up}guides/"${path && !/^(privacy|404)/.test(path) ? ' aria-current="page"' : ""}>Documentation</a><a class="gh" href="${site.repo}">${GITHUB}GitHub</a><a class="btn" href="${up}getting-started.html">Get started</a></nav></div></header>
${body}
<footer><canvas class="meadow" id="meadow" aria-hidden="true"></canvas><div class="wrap"><nav aria-label="Footer"><a href="${up}guides/">Documentation</a><a href="${site.repo}">GitHub</a><a href="${up}privacy.html">Privacy</a><a href="${site.repo}/issues">Report a problem</a><button class="link" type="button" id="still" hidden>Stop the motion</button></nav>
${site.name} is made by <a href="${site.maker.url}">${site.maker.name}</a>. Free for noncommercial use under the PolyForm Noncommercial license. Commercial use needs a separate license.</div></footer>
${path === "guides/" || path === "" || body.includes('data-scene="seasons"') ? `<script src="${up}assets/tree.js"></script>\n` : ""}<script type="module" src="${up}assets/${path === "guides/" ? "guides" : "site"}.js"></script>${path === "" ? `<script type="module" src="assets/home.js"></script>` : ""}
</body>
</html>
`.replace(/\n{2,}/g, "\n");
}
/** The picture at the top of a page: one part of a tree's life, with the page's title beside it. */
const SCENE = {
  "install.html": ["seed", "A seed needs water and a little time. So does the first start."],
  "getting-started.html": ["seed", "You say what you want. That is the seed. The rest grows from it."],
  "workshop.html": ["fruit", "Ask for a page, a dashboard, a video or a game, and watch it ripen."],
  "github-builds.html": ["seed", "Plant an idea as an issue. It grows on GitHub while your computer sleeps."],
  "api-keys.html": ["leaf", "Leaves let the light in. A key lets your agents reach a model."],
  "playground.html": ["seed", "Young trees start in a nursery. Try your team here first."],
  "run-gguf.html": ["leaf", "A leaf turns light into food. Your computer turns a model file into finished work."],
  "fine-tune-lora.html": ["rings", "A tree adds a ring for every year. Your model adds one for every round of learning."],
  "ai-agent-swarm.html": ["roots", "A banyan sends down root after root. Each one becomes a trunk, and it is still one tree."],
  "faq.html": ["fruit", "Open one small fig and hundreds of seeds are inside."],
  "privacy.html": ["roots", "Roots take only what the tree needs. So does this website."],
  "404.html": ["seasons", "This leaf has fallen. The tree is still here."],
};
const band = (kind, cap, say) => `<section class="scene ${kind}"><div class="wrap"><div class="say">${say}</div><canvas data-scene="${kind}" role="img" aria-label="${esc(cap)}"></canvas><p class="cap"><span>${esc(cap)}</span></p></div></section>`;
/** The documentation menu: open pages first, then the guides that need the free account. The same on every documentation page. */
const docsNav = (up, path, tree = "") => `<nav class="side" aria-label="Documentation">${tree}<details id="menu" open><summary>All documentation</summary><h2>Start here</h2><ul>${nav.map((p) => `<li><a href="${up}${p.file}"${p.file === path ? ' aria-current="page"' : ""}>${p.nav}</a></li>`).join("")}</ul>${guides.map((g) => `<h2>${g.group}</h2><ul>${g.list.map((x) => `<li><a data-id="${x.id}" data-sum="${esc(x.summary)}" href="${path ? "guides/" : ""}#${x.id}">${esc(x.title)}</a></li>`).join("")}</ul>`).join("")}</details></nav>`;

/** The most useful tools, by what they are for: [short name on the branch, heading, tools] */
const KINDS = [
  ["Shared", "Shared across your company's projects", ["<b>Context:</b> what one project learned about your business is there when the next one starts", "<b>Sessions:</b> any project can look up what was said and decided in another project's chats", "<b>Code:</b> a finished, tested part is offered to the next project before anyone writes it again", "<b>Kept apart:</b> give each company its own profile, and neither sees the other's work"]],
  ["Recording", "Sound and video", ["Records your screen, with your voice if you like", "Makes videos from a story, with a voice and captions", "Turns text into speech and mixes sound"]],
  ["Papers", "Papers", ["Reads and converts PDF, Word and Excel", "Reads scanned pages in Indian languages", "Saves reports as PDF, Word or Excel"]],
  ["Numbers", "Numbers", ["Brings in tables and sums them up", "Makes dashboards you can filter and refresh", "Forecasts the months ahead"]],
  ["Web", "Web", ["Searches the web and reads pages", "Shares its browser with you, so you can watch and take over", "Takes screenshots to check a page"]],
  ["Building", "Building", ["Writes and changes code", "Runs the tests and reports what failed", "Makes small games, and plays them to check they work"]],
];

/** The swarm that built PortalForge: finished pieces per AI model, from its own planning board (70 pieces, 26 of them sent back at least once). */
const CREW = [["Inkling", 1], ["GLM", 4], ["Mistral", 7], ["Laguna", 25], ["MiniMax", 19], ["Kimi", 6], ["Nemotron", 6], ["Lightning", 2]];

/** The hero's tree as a program: [part of the tree, part of a program, how far the job must be before it shows, side its pointer is on] */
const PARTS = [["Roots", "saved data and sign-in", 0.2, "right"], ["Trunk", "the main code", 0.42, "left"], ["Branches", "the features", 0.52, "right"], ["Leaves", "the screens people use", 0.72, "down"]];

/** One turn of the year is one turn of building software with agents: [season, step, what happens] */
const YEAR = [
  ["Spring", "Plan", "You say what you want. Agents read your past projects, write the user stories and ask you what is unclear. Nothing is built until you approve.", { leaves: ["New leaves", "one leaf, one user story"], branches: ["Branches", "agents split the work"], trunk: ["Trunk", "you approve the plan"], roots: ["Roots", "past projects are read first"] }],
  ["Summer", "Build", "A swarm of AI models builds at the same time. Each works on its own copy, so nobody waits and nobody breaks the main code.", { leaves: ["Figs", "finished stories"], branches: ["Branches", "one AI agent on each"], trunk: ["Trunk", "the main code stays safe"], roots: ["Roots", "code used again, not rewritten"] }],
  ["Autumn", "Test", "Every piece must pass its test. Work that fails falls away, and an agent reads why and tries again.", { leaves: ["Falling leaves", "work that failed its test"], branches: ["Branches", "an agent tries again"], trunk: ["Trunk", "only passing work joins"], roots: ["Roots", "older tests run again"] }],
  ["Monsoon", "Learn", "You release it and people use it. Feedback becomes new stories, and the lessons are kept, so the next project starts ahead.", { leaves: ["Rain", "feedback from real use"], branches: ["Branches", "new stories to grow"], trunk: ["Trunk", "the new version"], roots: ["Roots", "lessons kept for next time"] }],
];

/** What it can do: [part of the tree, heading, text, points, link text, link] */
const CAN = [
  ["seed", "Say what you want. It finishes the job.", "Describe the result in your own words. It works out the steps, does them, and keeps going until the job is done.", ["Makes a plan before it starts", "Tests its own work and fixes what fails", "Keeps going on long jobs without you watching"], "Try a first task", "install.html"],
  ["leaf", "Maybe not the fastest. Always yours.", "An online service may answer sooner. Here you still get the same kind of finished, tested result, with your privacy kept and your product in your own hands.", ["Private: with your own model, your files stay on your laptop or server", "In control: you approve the plan, and you can undo file changes", "In the open: the agents' planning board shows every piece of work"], "Run it with your own model", "run-gguf.html"],
  ["tools", "Tools that catch an agent's mistakes", "Every AI model slips. These six slips are real. They come from the records of six projects, and each one was caught by a tool before it did harm.", ["Agents asked to read or search files about 38,000 times", "They wrote or changed files about 10,600 times", "They ran tests about 6,500 times"], "Read common questions", "faq.html"],
  ["share", "Builds on what it already made", "Before an agent writes anything new, BuildBanyan looks through your earlier projects for a part that already works. The part moves over with its notes, so the next agent starts with what the last one learned.", ["Finds a matching part for each piece of work", "Shares the notes: what it does, how to use it, what to watch for", "Sends work back when it ignores a part you already have"], "See how the agents work together", "ai-agent-swarm.html"],
  ["orchard", "Hundreds of tools, and one memory for the whole company", "One branch, many kinds of fruit. You say what you need, and the agents pick the tool. What they learn and build in one project is ready for your next one.", KINDS, "Browse the documentation", "guides/"],
];

const home = `<main id="main"><div id="demo"><div class="hero"><div class="wrap"><div class="say">
<h1>Describe it. A swarm of AI agents <span class="grown">builds it.<svg viewBox="0 0 200 22" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M3 15C30 3 46 19 72 11S118 4 140 12s36 4 57-5"/></svg></span></h1>
<p class="lead punch"><b>They plan it, write it, test it and fix their own mistakes.</b> You approve the plan and keep the code. It runs on your laptop, your own server or GitHub.</p>
<pre tabindex="0"><code>git clone https://github.com/stitaP/buildbanyan.git
cd buildbanyan
./start.sh</code></pre>
<div class="acts"><a class="btn" href="getting-started.html">Get started</a><a class="btn plain" href="#can">See what it can do</a><a class="btn plain gh" href="${site.repo}">${GITHUB}View on GitHub</a></div></div>
<div class="stage"><div class="sun"></div><div class="cloud" aria-hidden="true"></div><canvas id="tree" role="img" aria-label="A tree that grows from a seed as the sample job gets done"></canvas><ul class="parts" aria-label="The parts of a program, as parts of a tree">${PARTS.map(([part, what, from, side]) => `<li class="${part.toLowerCase()} ${side}" data-from="${from}"><b>${part}</b><span>${what}</span></li>`).join("")}</ul></div></div></div>
<section class="soil" aria-label="Sample job"><div class="wrap"><div class="year" role="group" aria-label="The seasons of a project built with AI">${YEAR.map(([season, step]) => `<button type="button"><i>${season}</i><b>${step}</b></button>`).join("")}</div><div class="told">${YEAR.map(([, , text]) => `<p>${text}</p>`).join("")}</div><script type="application/json" id="seasons">${JSON.stringify(YEAR.map((y) => y[3]))}</script><div class="jobs"><h2>Watch a job grow</h2><div class="pick" id="pick"><button data-job="shop">An online shop</button><button data-job="form">A contact form</button><button data-job="report">A sales report</button></div><span class="note">A sample. <a href="guides/#project-builder/real-projects">See real projects</a></span></div>
<div class="work"><ol class="steps" id="steps"></ol><div class="browser" id="site" role="img"></div></div><div class="scrub"><label for="growth">Drag to grow</label><input type="range" id="growth" min="0" max="100" value="0"><button class="again" id="again">Play again</button></div></div></section></div>
<section class="swarm" id="swarm"><div class="wrap"><h2>One project.<br>A whole swarm of agents.</h2>
<p class="lead">A banyan stands on many trunks, yet it is one tree. Hand over a design, and a swarm of AI models builds it the same way: many at once, each on its own piece, all holding up one project.</p></div>
<canvas data-scene="swarm" data-crew="${CREW.map((x) => x[1]).join(",")}" role="img" aria-label="A banyan tree on eight trunks. Each trunk is an AI model, and each leaf is a piece of work it finished"></canvas>
<div class="crew"><ul>${CREW.map(([n, c]) => `<li><b>${n}</b><span>${c}</span></li>`).join("")}</ul><div class="wrap"><p id="tally"><b>Eight AI models worked together on an app for making how-to videos and help guides.</b> They finished 70 pieces of it. 26 of those failed at first, went back, and were fixed. A person still helped at times.</p>
<div class="how"><div><h3>The manager plans</h3><p>It splits the design into pieces. You approve them before work starts.</p></div><div><h3>The best model gets the job</h3><p>Each piece goes to the model that has done that kind of work well.</p></div><div><h3>Nobody gets in the way</h3><p>Every agent works in its own copy of the project.</p></div><div><h3>Stuck work moves on</h3><p>When a model keeps failing, another one takes over.</p></div></div><div class="acts"><a class="btn" href="playground.html">Try a swarm in your browser</a><a class="btn plain" href="ai-agent-swarm.html">See how the swarm works</a></div></div></div></section>
<section class="yours"><div class="wrap"><h2>Watch every piece move</h2>
<p class="lead">This is BuildBanyan's own planning board, replaying a real afternoon: 7 December, when agents built a spreadsheet app. Failed work goes back, and nothing counts as done until it passes.</p>
<div class="plan" id="plan" role="img" aria-label="The planning board with its six columns: waiting, ready, running, review, blocked and done. Cards move as agents take them, finish them or have them sent back."><div class="across" aria-hidden="true"><div class="lanes"></div></div><p aria-hidden="true"></p></div></div></section>
<section class="wrap can" id="can"><h2 class="big">What it can do for you</h2><div class="ways">
${CAN.map(([kind, h, text, points, go, href]) => `<div class="way${kind === "orchard" ? " wide" : ""}">${kind === "share" ? '<div class="pic tools share" id="share"><div class="weak" role="group" aria-label="Choose a project"></div><ol></ol></div>' : kind === "tools" ? '<div class="pic tools" id="tools"><div class="weak" role="group" aria-label="Choose a mistake"></div><ol></ol></div>' : `<div class="pic ${kind}"><canvas data-scene="${kind}"${kind === "orchard" ? ` data-names="${KINDS.map((x) => x[0]).join("|")}"` : ""} aria-hidden="true"></canvas></div>`}${LEAF}<div class="txt"><h3>${h}</h3><p>${text}</p>${kind === "orchard" ? `<div class="kinds">${points.map(([, h4, list], i) => `<div data-kind="${i}"><h4>${h4}</h4><ul>${list.map((x) => `<li>${x}</li>`).join("")}</ul></div>`).join("")}</div>` : `<ul>${points.map((x) => `<li>${x}</li>`).join("")}</ul>`}<a href="${href}">${go}</a></div></div>`).join("\n")}
</div></section>
<section class="wrap begin"><canvas data-scene="project" role="img" aria-label="A seed in the ground grows roots, labelled auth, database, business logic, job queue and file storage: the backend. The trunk is the API. The branches are pages, navigation, components, forms and charts: the frontend."></canvas><div><h2 class="big">Plant yours today</h2><p class="lead">Setup is three installs and one command. The documentation walks you through it, then through everything else.</p><div class="acts"><a class="btn" href="guides/">Open the documentation</a><a class="btn plain" href="${site.repo}">View on GitHub</a></div><p class="hint">Free for noncommercial use.</p></div></section></main>`;

const IDP = { "google.com": ["Google", '<svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.96 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z"/></svg>'], "github.com": ["GitHub", '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.48-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.81.06 1.23.83 1.23.83.72 1.23 1.88.88 2.34.67.07-.52.28-.88.5-1.08-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.01.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z"/></svg>'] };
const idps = (testApi ? Object.keys(IDP) : site.signIn).filter((id) => IDP[id]);
const guidesPage = `<main id="main"><div class="wrap reader">${docsNav("../", "", '<div class="readtree" id="grown" hidden><canvas id="readtree" aria-hidden="true"></canvas><p id="readnote"></p></div>')}<div class="page"><div id="gate"><h1>Documentation</h1><p class="lead">Start with the open pages. A free account opens all ${guides.flatMap((g) => g.list).length} detailed guides.</p>
<ul class="starts">${nav.map((p) => `<li><a href="../${p.file}">${LEAF}<b>${p.nav}</b><span>${esc(p.short)}</span></a></li>`).join("")}</ul>
<h2>Detailed guides, free with an account</h2><div class="auth"><div class="pre" id="pre"><h3 id="pret">${esc(guides[0].list[0].title)}</h3><p id="pres">${esc(guides[0].list[0].summary)}</p><div id="preflow"></div><p class="hint">Choose a guide in the menu to see what it covers.</p></div>
<div class="card"><canvas id="sprout" aria-hidden="true"></canvas><form id="form"><h2 id="ftitle">Create your free account</h2>${idps.length ? `<div id="idps">${idps.map((id) => `<button class="idp" type="button" data-idp="${id}">${IDP[id][1]}Continue with ${IDP[id][0]}</button>`).join("")}<p class="or"><span>or use your email</span></p></div>` : ""}<label for="email">Email</label><input id="email" type="email" autocomplete="email" required>
<div id="pwrow"><label for="password">Password</label><input id="password" type="password" autocomplete="new-password" minlength="8" required aria-describedby="pwhint"><p class="hint" id="pwhint">At least 8 characters.</p></div>
<button class="btn" id="submit">Sign up</button><p class="msg" id="msg" role="status"></p><p class="hint" id="agree">We store your email to open the guides for you. <a href="../privacy.html">Privacy</a></p>
<button class="link" type="button" id="swap">I already have an account</button> <button class="link" type="button" id="forgot" hidden>Forgot password</button></form><noscript><p>Signing in needs JavaScript.</p></noscript></div></div></div>
<div id="app" hidden><div class="account"><span id="who"></span><button class="link" id="account">Account</button><button class="link" id="out">Sign out</button></div>
<div id="acct" class="account" hidden><span id="acctmsg" role="status"></span><button class="link" id="del">Delete my account</button></div>
<article id="doc" tabindex="-1"></article></div></div></div></main>
<script type="application/json" id="cfg">${json({ ...fb, name: site.name, test: testApi, guides: guides.flatMap((g) => g.list).map(({ id, title }) => ({ id, title })) })}</script>`;

rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, "guides"), { recursive: true });
cpSync(join(HERE, "assets"), join(OUT, "assets"), { recursive: true });
const UI = join(HERE, "../agent/ui");   // BuildBanyan app uses the same colours and the same tree
cpSync(join(UI, "tree.js"), join(OUT, "assets", "tree.js"));
writeFileSync(join(OUT, "assets", "style.css"), readFileSync(join(UI, "tokens.css"), "utf8") + readFileSync(join(HERE, "assets", "style.css"), "utf8"));
const write = (p, s) => writeFileSync(join(OUT, p), s);
const maker = { "@type": "Organization", name: site.maker.name, url: site.maker.url };
const homeDesc = "A swarm of AI agents that plans, builds, tests and fixes your project. Run it on your laptop or your own server, with local LLMs in GGUF files, online models, or both.";
write("index.html", layout({ title: "BuildBanyan: a swarm of AI agents on your laptop or server", description: homeDesc, path: "", body: home, ld: [
  { "@type": "WebSite", name: site.name, alternateName: ["stitaP BuildBanyan", "stitaP Tool Harness"], url: `${site.url}/`, publisher: maker },
  { "@type": "SoftwareApplication", name: site.name, applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows, Linux", description: homeDesc, url: `${site.url}/`, author: maker, downloadUrl: site.repo, license: `${site.repo}/blob/main/LICENSE`, offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free for noncommercial use" } }] }));
const LAUNCH = `<div class="acts"><a class="btn" href="${site.playground}" target="_blank" rel="noopener">Open the playground</a></div><p class="hint">Opens on StackBlitz in a new tab.</p>`;
for (const p of pages) {
  const { html } = render(p.body), ld = [], [, h1, first = "", rest] = html.match(/^\s*(<h1[\s\S]*?<\/h1>)\s*(<p>[\s\S]*?<\/p>)?([\s\S]*)$/), [kind, cap] = SCENE[p.file];
  if (p.nav) ld.push({ "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: site.name, item: `${site.url}/` }, { "@type": "ListItem", position: 2, name: p.nav, item: `${site.url}/${p.file}` }] });
  if (p.faq) ld.push({ "@type": "FAQPage", mainEntity: [...p.body.matchAll(/^## (.+)\n+([\s\S]*?)(?=\n## |$(?![\s\S]))/gm)].map(([, q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: render(a.trim()).html } })) });
  else if (p.nav) ld.push({ "@type": "TechArticle", headline: p.title, description: p.description, url: `${site.url}/${p.file}` });
  write(p.file, layout({ title: p.title, description: p.description, path: p.file, body: `<main id="main">${band(kind, cap, h1 + first.replace("<p>", '<p class="lead">') + (p.launch ? LAUNCH : ""))}${p.nav ? `<div class="wrap reader">${docsNav("", p.file)}<div class="doc">${rest}${p.try ? LAUNCH : ""}</div></div>` : `<div class="wrap doc">${rest}</div>`}</main>`, ld }));
}
write("guides/index.html", layout({ title: "Documentation", description: "BuildBanyan documentation: install it, run a GGUF file, fine-tune a model, build with an agent swarm. A free account opens the detailed guides.", path: "guides/", body: guidesPage, up: "../" }));
write("404.html", layout({ title: "Page not found", description: "This page does not exist.", path: "404.html", index: false, up: `${new URL(site.url).pathname}/`, body: `<main id="main">${band(...SCENE["404.html"], `<h1>Page not found</h1><p class="lead">The address may have changed. Start from the <a href="${site.url}/">home page</a>.</p>`)}</main>` }));
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["", ...pages.map((p) => p.file), "guides/"].map((p) => `<url><loc>${site.url}/${p}</loc></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
write("llms.txt", `# ${site.name}\n\n> ${homeDesc}\n\n## Pages\n\n${nav.map((p) => `- [${p.title}](${site.url}/${p.file}): ${p.description}`).join("\n")}\n\n## Source\n\n- [BuildBanyan on GitHub](${site.repo})\n`);
// the engine had a page of its own once; send old links to the page that replaced it
write("rust-inference-engine.html", `<!doctype html><html lang="en"><meta charset="utf-8"><title>Run a GGUF file</title><meta name="robots" content="noindex"><link rel="canonical" href="${site.url}/run-gguf.html"><meta http-equiv="refresh" content="0;url=run-gguf.html"><p><a href="run-gguf.html">Run a GGUF file</a></p></html>`);
write(".nojekyll", "");
if (!existsSync(join(OUT, "assets", "social.png"))) console.warn("warning: assets/social.png is missing");
if (!fb.apiKey || !fb.projectId) console.warn("note: no Firebase settings, so the sign-up form is off (see website/README.md)");
console.log(`built ${pages.length + 3} pages in ${OUT}`);
