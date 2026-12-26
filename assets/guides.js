/** Sign-up, sign-in and the guide reader. Talks to Firebase's REST API directly. Google's sign-in script loads only when a visitor picks Google or GitHub. */
import { enliven, flow } from "./flow.js";
import { projects } from "./projects.js";
import { LABELS, scene, vine } from "./life.js";
import { addCopy, fold } from "./site.js";
const KINDS = Object.keys(LABELS);
const cfg = JSON.parse(document.getElementById("cfg").textContent);
const local = ["localhost", "127.0.0.1"].includes(location.hostname) && cfg.test;   // the test server stands in for Google
const AUTH = local || "https://identitytoolkit.googleapis.com", TOKEN = local || "https://securetoken.googleapis.com", STORE = local || "https://firestore.googleapis.com";
const $ = (id) => document.getElementById(id), KEY = "stitap-docs-session";
let session = null; try { session = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ }
const save = (s) => { session = s; s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); };

const TEXT = {
  EMAIL_EXISTS: "That email already has an account. Sign in instead.", INVALID_EMAIL: "Enter a complete email address, such as name@example.com.",
  INVALID_LOGIN_CREDENTIALS: "The email or password is not right. Try again, or reset your password.", EMAIL_NOT_FOUND: "The email or password is not right. Try again, or reset your password.", INVALID_PASSWORD: "The email or password is not right. Try again, or reset your password.",
  WEAK_PASSWORD: "Choose a longer password, with at least 8 characters.", PASSWORD_DOES_NOT_MEET_REQUIREMENTS: "Choose a stronger password.", TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Wait a few minutes, then try again.",
  USER_DISABLED: "This account is turned off.", CREDENTIAL_TOO_OLD_LOGIN_AGAIN: "For safety, sign out, sign in again and then delete the account.",
};
async function call(url, options) {
  let r; try { r = await fetch(url, options); } catch { throw new Error("Could not reach the sign-in service. Check your connection and try again."); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const code = String(d.error?.message ?? "").split(/[ :]/)[0]; const e = new Error(TEXT[code] ?? "Something went wrong. Try again in a moment."); e.status = r.status; e.code = code; throw e; }
  return d;
}
const auth = (action, body) => call(`${AUTH}/v1/accounts:${action}?key=${encodeURIComponent(cfg.apiKey)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const start = (d) => save({ email: d.email, idToken: d.idToken, refreshToken: d.refreshToken, until: Date.now() + (Number(d.expiresIn) - 60) * 1000 });
async function token(force) {
  if (!force && session.until > Date.now()) return session.idToken;
  const d = await call(`${TOKEN}/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: session.refreshToken }) });
  save({ ...session, idToken: d.id_token, refreshToken: d.refresh_token, until: Date.now() + (Number(d.expires_in) - 60) * 1000 });
  return session.idToken;
}

let mode = "up";
function setMode(m) {
  mode = m; const up = m === "up", reset = m === "reset";
  $("ftitle").textContent = up ? "Create your free account" : reset ? "Reset your password" : "Sign in";
  $("submit").textContent = up ? "Sign up" : reset ? "Email me a reset link" : "Sign in";
  $("pwrow").hidden = reset; if ($("idps")) $("idps").hidden = reset; $("password").required = !reset; $("password").autocomplete = up ? "new-password" : "current-password"; $("password").minLength = up ? 8 : 0;
  $("pwhint").hidden = !up; $("agree").hidden = !up; $("swap").textContent = up ? "I already have an account" : "Create an account"; $("forgot").hidden = up || reset;
  say("");
}
const say = (t, ok) => { $("msg").textContent = t; $("msg").className = `msg ${ok ? "ok" : "err"}`; };
$("swap").onclick = () => setMode(mode === "up" ? "in" : "up");
$("forgot").onclick = () => setMode("reset");
$("form").onsubmit = async (e) => {
  e.preventDefault(); const email = $("email").value.trim(), password = $("password").value; $("submit").disabled = true; say("");
  try {
    if (mode === "reset") {
      try { await auth("sendOobCode", { requestType: "PASSWORD_RESET", email }); } catch (x) { if (x.code !== "EMAIL_NOT_FOUND") throw x; }
      say("If that address has an account, a reset link is on its way.", true);
    } else {
      const d = await auth(mode === "up" ? "signUp" : "signInWithPassword", { email, password, returnSecureToken: true }); start(d);
      if (mode === "up") auth("sendOobCode", { requestType: "VERIFY_EMAIL", idToken: d.idToken }).catch(() => {});
      $("password").value = ""; show(true);
    }
  } catch (x) { say(x.message); } finally { $("submit").disabled = false; }
};
/** Google or GitHub: their own window asks for the password, so this page never sees it. */
const SDK = "https://www.gstatic.com/firebasejs/12.6.0";
const SOCIAL = {
  "auth/popup-closed-by-user": "", "auth/cancelled-popup-request": "", "auth/user-cancelled": "",
  "auth/popup-blocked": "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.",
  "auth/account-exists-with-different-credential": "That email already has an account. Sign in the way you did before.",
  "auth/operation-not-allowed": "This sign-in is not open yet. Use your email instead.", "auth/user-disabled": TEXT.USER_DISABLED,
};
async function social(id) {
  if (local) return auth("signInWithIdp", { providerId: id, returnSecureToken: true });
  let app, a; try { [app, a] = await Promise.all([import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`)]); } catch { throw new Error("Could not load the sign-in window. Check your connection or use your email."); }
  const box = a.initializeAuth(app.getApps()[0] ?? app.initializeApp({ apiKey: cfg.apiKey, projectId: cfg.projectId, authDomain: `${cfg.projectId}.firebaseapp.com` }), { persistence: a.inMemoryPersistence, popupRedirectResolver: a.browserPopupRedirectResolver });
  const provider = id === "github.com" ? new a.GithubAuthProvider() : new a.GoogleAuthProvider(); if (id === "github.com") provider.addScope("user:email"); else provider.setCustomParameters({ prompt: "select_account" });
  try { const { user } = await a.signInWithPopup(box, provider); return { email: user.email ?? user.displayName ?? "your account", idToken: await user.getIdToken(), refreshToken: user.refreshToken, expiresIn: "3600" }; }
  catch (x) { throw new Error(SOCIAL[x.code] ?? "Sign-in did not finish. Try again, or use your email."); }
}
document.querySelectorAll("[data-idp]").forEach((b) => { b.onclick = async () => { b.disabled = true; say(""); try { start(await social(b.dataset.idp)); show(true); } catch (x) { say(x.message); } finally { b.disabled = false; } }; });
function signOut(note) { save(null); cache.clear(); $("doc").replaceChildren(); show(); setMode("in"); if (note) say(note); }
$("out").onclick = () => signOut();
$("account").onclick = () => { $("acct").hidden = !$("acct").hidden; };
$("del").onclick = async () => {
  if (!confirm(`Delete the account ${session.email}? This cannot be undone.`)) return;
  try { await auth("delete", { idToken: await token() }); signOut("Your account was deleted."); $("msg").className = "msg ok"; } catch (x) { $("acctmsg").textContent = x.message; }
};

const cache = new Map();
async function load(id, retry = true) {
  if (cache.has(id)) return cache.get(id);
  const t = await token();
  try {
    const d = await call(`${STORE}/v1/projects/${cfg.projectId}/databases/(default)/documents/guides/${id}?mask.fieldPaths=html&mask.fieldPaths=toc`, { headers: { authorization: `Bearer ${t}` } });
    const g = { html: d.fields.html.stringValue, toc: JSON.parse(d.fields.toc.stringValue) }; cache.set(id, g); return g;
  } catch (x) { if (retry && x.status === 401) { await token(true); return load(id, false); } throw x; }
}
let shown = "", unlive = () => {}, reading = null;
/** The tree beside the guide: it grows with each section the reader reaches. */
function grown(n, total) {
  if (!window.StitapTree || !total) return; reading ??= window.StitapTree($("readtree"), { seed: 9 });
  reading.grow(0.13 + 0.87 * n / total, 1100).bloom(n === total); $("readnote").textContent = n === total ? "You reached the end" : `${n} of ${total} sections reached`;
}
// without an account, the page plays each guide's idea in turn; choosing one in the menu stops at it
const picks = [...document.querySelectorAll(".side a[data-id]")]; let hold = false;
function pick(b) { picks.forEach((x) => { x === b ? x.setAttribute("aria-current", "true") : x.removeAttribute("aria-current"); }); $("pret").textContent = b.textContent; $("pres").textContent = b.dataset.sum; flow($("preflow"), b.dataset.id, { onend: hold ? undefined : () => pick(picks[(picks.indexOf(b) + 1) % picks.length]) }); }
$("preflow").addEventListener("hold", () => { hold = true; });
async function show(focus) {
  $("gate").hidden = !!session; $("app").hidden = $("grown").hidden = !session;
  if (!session) { shown = ""; const b = picks.find((x) => x.dataset.id === location.hash.slice(1).split("/")[0]); if (b) { hold = true; pick(b); $("pre").scrollIntoView({ block: "center" }); } else pick(picks[0]); return; }
  $("preflow").stopFlow?.();
  $("who").textContent = session.email;
  const [id, at] = decodeURIComponent(location.hash.slice(1)).split("/"), g = cfg.guides.find((x) => x.id === id) ?? cfg.guides[0];
  for (const a of document.querySelectorAll(".side a")) a.dataset.id === g.id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  if (shown !== g.id) {
    const doc = $("doc"); shown = g.id; doc.innerHTML = "<p>Loading the guide…</p>";
    try {
      const { html, toc } = await load(g.id); if (shown !== g.id || !session) return;
      doc.innerHTML = html;   // written only by the owner's publish script, which escapes all text
      const items = toc.filter((x) => x.n === 2);
      if (items.length > 2) { const d = document.createElement("details"); d.className = "toc"; d.innerHTML = "<summary>In this guide</summary><ul></ul>"; for (const x of items) { const li = document.createElement("li"), a = document.createElement("a"); a.href = `#${g.id}/${x.id}`; a.innerHTML = x.text; li.append(a); d.lastChild.append(li); } (doc.querySelector("h1") ?? doc.firstChild).after(d); }
      doc.querySelectorAll('a[href^="#"]').forEach((a) => { const h = a.getAttribute("href").slice(1); if (!cfg.guides.some((x) => x.id === h.split("/")[0])) a.href = `#${g.id}/${h}`; });
      const pic = document.createElement("div"); (doc.querySelector("h1") ?? doc.firstChild).after(pic); flow(pic, g.id); if (g.id === "project-builder") { const real = document.createElement("div"); pic.after(real); projects(real); } unlive();
      const kind = KINDS[cfg.guides.indexOf(g) % KINDS.length], art = document.createElement("div"); art.className = `gscene ${kind}`; art.innerHTML = `<canvas data-scene="${kind}" aria-hidden="true"></canvas><p class="cap"><span></span></p>`; pic.before(art); art.querySelector("span").textContent = LABELS[kind];
      const off = scene(art.firstChild, kind, { note: (t) => { art.querySelector("span").textContent = t ?? LABELS[kind]; } }), stop1 = enliven(doc, grown), stop2 = vine(doc); unlive = () => { off(); stop1(); stop2(); }; doc.classList.remove("fresh"); void doc.offsetWidth; doc.classList.add("fresh");
      doc.querySelectorAll("pre").forEach(addCopy); document.title = `${g.title} | ${cfg.name}`;
      if (!at) scrollTo(0, 0); if (focus !== undefined) doc.focus({ preventScroll: true });
    } catch (x) {
      shown = "";
      if (["TOKEN_EXPIRED", "USER_NOT_FOUND", "USER_DISABLED", "INVALID_REFRESH_TOKEN"].includes(x.code) || x.status === 401) return signOut("Your sign-in has ended. Sign in again.");
      doc.textContent = x.status === 404 ? "This guide is not published yet." : x.message;
    }
  }
  if (at) document.getElementById(at)?.scrollIntoView();
}
addEventListener("hashchange", () => { fold(); show(true); });
if (!cfg.apiKey) { $("submit").disabled = true; say("Sign-up is not open yet."); } else setMode("up");
show();

// the seedling on the sign-up card grows as the form fills in
if (window.StitapTree) {
  const t = window.StitapTree($("sprout"), { seed: 3 }), look = () => { const e = $("email"), pw = $("password").value.length; t.grow(0.13 + (e.value && e.checkValidity() ? 0.32 : Math.min(0.12, e.value.length * 0.012)) + Math.min(1, pw / 8) * 0.4, 700); };
  $("form").addEventListener("input", look); t.grow(0.13, 1500);
}
