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
const order = ["install", "run-gguf", "rust-inference-engine", "fine-tune-lora", "ai-agent-swarm", "faq"];
const nav = order.map((o) => pages.find((p) => p.file === `${o}.html`));

function layout({ title, description, path, body, ld = [], index = true, up = "" }) {
  const url = `${site.url}/${path}`, full = title.includes("stitaP") ? title : `${title} | stitaP`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${url}">` : `<meta name="robots" content="noindex">`}
<meta property="og:type" content="website"><meta property="og:site_name" content="${site.name}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${site.url}/assets/social.png"><meta property="og:image:alt" content="stitaP Tool Harness: run AI agents on local models"><meta name="twitter:card" content="summary_large_image">
${site.googleVerification ? `<meta name="google-site-verification" content="${esc(site.googleVerification)}">` : ""}
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${up}assets/style.css">
${ld.map((x) => `<script type="application/ld+json">${json({ "@context": "https://schema.org", ...x })}</script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="${up || "./"}">${site.name}</a>
<nav aria-label="Main">${nav.map((p) => `<a href="${up}${p.file}"${p.file === path ? ' aria-current="page"' : ""}>${p.nav}</a>`).join("")}<a href="${site.repo}">GitHub</a></nav>
<a class="btn" href="${up}guides/">Guides</a></div></header>
${body}
<footer><div class="wrap"><nav aria-label="Footer">${nav.map((p) => `<a href="${up}${p.file}">${p.nav}</a>`).join("")}<a href="${up}privacy.html">Privacy</a><a href="${site.repo}/issues">Report a problem</a></nav>
Free for noncommercial use under the PolyForm Noncommercial license. Commercial use needs a separate license.</div></footer>
<script type="module" src="${up}assets/${path === "guides/" ? "guides" : "site"}.js"></script>
</body>
</html>
`.replace(/\n{2,}/g, "\n");
}
const guideList = (up = "") => `<ul class="guidelist">${guides.map((g) => `<li><h3>${g.group}</h3><ul>${g.list.map((x) => `<li><a href="${up}guides/#${x.id}">${esc(x.title)}</a></li>`).join("")}</ul></li>`).join("")}</ul>`;

const home = `<main id="main"><div class="wrap hero"><div>
<h1>An AI team that works on your own computer</h1>
<p class="lead">Chatbots tell you how to do the work. This one does it. Describe what you want, and it plans, builds, tests and fixes its own mistakes, with no bill for every question.</p>
<pre tabindex="0"><code>git clone https://github.com/stitaP/tool-harness.git
cd tool-harness
./start.sh</code></pre>
<div class="acts"><a class="btn" href="install.html">Install it</a><a class="btn plain" href="run-gguf.html">Run a GGUF file</a></div></div>
<aside class="ticket" aria-label="Example: how a card is checked"><h2>Task: add a contact form</h2><p>The AI says it is finished. The harness checks for itself.</p>
<ul><li class="no">First try: the form did not send. Sent back.</li><li>Second try: the form works</li><li>Everything built earlier still works</li><li>The work is saved</li><li><strong>Task done</strong></li></ul></aside></div>
<div class="wrap"><h2>What it can do for you</h2><div class="ways">
<div><h3>It finishes the job</h3><p>Give it a goal and it keeps working until the goal is met. It asks before anything risky, and you can undo its changes.</p><a href="install.html">Install and try a first task</a></div>
<div><h3>Turn an idea into an app</h3><p>Describe it, approve the plan, and several AI models build it together. Each takes the work it does best.</p><a href="ai-agent-swarm.html">See how the team works</a></div>
<div><h3>Keep your work with you</h3><p>Run a free AI model on your own computer. Your files stay there unless you ask it to use an online service.</p><a href="run-gguf.html">Load and run a GGUF file</a></div>
<div><h3>Our own engine, built in Rust</h3><p>Made from scratch to help small models use their tools without mistakes that stop the work.</p><a href="rust-inference-engine.html">Meet the Rust engine</a></div>
<div><h3>An AI that knows your business</h3><p>Teach a small model from your own manual, then test it on questions it has never seen. No graphics card needed.</p><a href="fine-tune-lora.html">See how training works</a></div>
<div><h3>367 ready-made tools</h3><p>Documents, finance, reports, scanned pages, web browsing and more, plus links to the apps you already use.</p><a href="guides/#agent-runtime">Read the guide</a></div>
</div><h2>What it has already built</h2><p class="lead">Two complete web applications, delivered in 153 and 80 separately tested pieces, and a whole business system for a cookie company: owner's dashboard, team apps, online shop, payments and delivery routes. A person still helped at times.</p></div>
<div class="band"><div class="wrap"><h2>Full guides, free with an account</h2><p class="lead">Step-by-step help for setting up, solving problems and getting more done. Sign up with an email address.</p>${guideList()}<a class="btn" href="guides/">Sign up free</a></div></div></main>`;

const guidesPage = `<main id="main"><div class="wrap auth" id="gate"><div><h1>Read the full guides</h1><p class="lead">Sign up once, free. Your account opens every guide: configuration, troubleshooting, the agent, the swarm, fine-tuning and the tool catalog.</p>
<h2>What is inside</h2><ul>${guides.flatMap((g) => g.list).slice(0, 11).map((x) => `<li><strong>${esc(x.title)}.</strong> ${esc(x.summary)}</li>`).join("")}</ul>
<p>Only want to start? <a href="../install.html">Install</a> and <a href="../run-gguf.html">run a GGUF file</a> need no account.</p></div>
<div><form id="form"><h2 id="ftitle">Create your free account</h2><label for="email">Email</label><input id="email" type="email" autocomplete="email" required>
<div id="pwrow"><label for="password">Password</label><input id="password" type="password" autocomplete="new-password" minlength="8" required aria-describedby="pwhint"><p class="hint" id="pwhint">At least 8 characters.</p></div>
<button class="btn" id="submit">Sign up</button><p class="msg" id="msg" role="status"></p><p class="hint" id="agree">We store your email to open the guides for you. <a href="../privacy.html">Privacy</a></p>
<button class="link" type="button" id="swap">I already have an account</button> <button class="link" type="button" id="forgot" hidden>Forgot password</button></form><noscript><p>Signing in needs JavaScript.</p></noscript></div></div>
<div class="wrap" id="app" hidden><div class="account"><span id="who"></span><button class="link" id="account">Account</button><button class="link" id="out">Sign out</button></div>
<div id="acct" class="account" hidden><span id="acctmsg" role="status"></span><button class="link" id="del">Delete my account</button></div>
<div class="reader"><nav class="side" aria-label="Guides"><details id="menu" open><summary>All guides</summary>${guides.map((g) => `<h2>${g.group}</h2><ul>${g.list.map((x) => `<li><a data-id="${x.id}" href="#${x.id}">${esc(x.title)}</a></li>`).join("")}</ul>`).join("")}</details></nav><article id="doc" tabindex="-1"></article></div></div></main>
<script type="application/json" id="cfg">${json({ ...fb, name: site.name, test: testApi, guides: guides.flatMap((g) => g.list).map(({ id, title }) => ({ id, title })) })}</script>`;

rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, "guides"), { recursive: true });
cpSync(join(HERE, "assets"), join(OUT, "assets"), { recursive: true });
const write = (p, s) => writeFileSync(join(OUT, p), s);
const homeDesc = "An AI tool harness that does the work on your own computer: it plans, builds, tests and fixes its mistakes. Run AI agents on local LLMs and GGUF files, with our own Rust engine.";
write("index.html", layout({ title: "stitaP Tool Harness: run AI agents on local LLMs", description: homeDesc, path: "", body: home, ld: [
  { "@type": "WebSite", name: site.name, alternateName: ["stitaP", "Tool Harness"], url: `${site.url}/` },
  { "@type": "SoftwareApplication", name: site.name, applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows, Linux", description: homeDesc, url: `${site.url}/`, downloadUrl: site.repo, license: `${site.repo}/blob/main/LICENSE`, offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free for noncommercial use" } }] }));
for (const p of pages) {
  const { html } = render(p.body), ld = [];
  if (p.nav) ld.push({ "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: site.name, item: `${site.url}/` }, { "@type": "ListItem", position: 2, name: p.nav, item: `${site.url}/${p.file}` }] });
  if (p.faq) ld.push({ "@type": "FAQPage", mainEntity: [...p.body.matchAll(/^## (.+)\n+([\s\S]*?)(?=\n## |$(?![\s\S]))/gm)].map(([, q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: render(a.trim()).html } })) });
  else if (p.nav) ld.push({ "@type": "TechArticle", headline: p.title, description: p.description, url: `${site.url}/${p.file}` });
  write(p.file, layout({ title: p.title, description: p.description, path: p.file, body: `<main id="main" class="wrap doc">${html}</main>`, ld }));
}
write("guides/index.html", layout({ title: "Guides: configuration, troubleshooting and reference", description: "Sign up free to read the full stitaP Tool Harness guides: configuration, troubleshooting, agent swarm, fine-tuning and the tool catalog.", path: "guides/", body: guidesPage, up: "../" }));
write("404.html", layout({ title: "Page not found", description: "This page does not exist.", path: "404.html", index: false, up: `${new URL(site.url).pathname}/`, body: `<main id="main" class="wrap doc"><h1>Page not found</h1><p>The address may have changed. Start from the <a href="${site.url}/">home page</a>.</p></main>` }));
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["", ...pages.map((p) => p.file), "guides/"].map((p) => `<url><loc>${site.url}/${p}</loc></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
write("llms.txt", `# ${site.name}\n\n> ${homeDesc}\n\n## Pages\n\n${nav.map((p) => `- [${p.title}](${site.url}/${p.file}): ${p.description}`).join("\n")}\n\n## Source\n\n- [Tool harness](${site.repo})\n- [Rust inference engine](${site.engine})\n`);
write(".nojekyll", "");
if (!existsSync(join(OUT, "assets", "social.png"))) console.warn("warning: assets/social.png is missing");
if (!fb.apiKey || !fb.projectId) console.warn("note: no Firebase settings, so the sign-up form is off (see website/README.md)");
console.log(`built ${pages.length + 3} pages in ${OUT}`);
