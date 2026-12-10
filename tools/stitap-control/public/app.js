// stitaP Control front end: status polling, stack buttons, a tmux-backed terminal over a WebSocket, saved scripts.
"use strict";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const gib = (b) => (b / 1073741824).toFixed(1);
const hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");

async function api(path, opts = {}) {
  const init = { method: opts.method ?? "GET", headers: {} };
  if (init.method !== "GET") { init.headers["content-type"] = "application/json"; init.headers["x-sc"] = "1"; init.body = JSON.stringify(opts.body ?? {}); }
  const r = await fetch(path, init);
  if (r.status === 401 && path !== "/api/login") { showLogin(); throw new Error("login required"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500); }

// two-tap confirmation (no browser dialogs)
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-confirm]");
  if (!b) return;
  if (b.classList.contains("armed")) { b.classList.remove("armed"); b.textContent = b.dataset.label; return; }
  e.stopImmediatePropagation(); e.preventDefault();
  b.dataset.label = b.textContent; b.classList.add("armed"); b.textContent = "Tap again: " + b.dataset.confirm.replace(/\?$/, "");
  setTimeout(() => { if (b.classList.contains("armed")) { b.classList.remove("armed"); b.textContent = b.dataset.label; } }, 4000);
}, true);

// ── login ──
function showLogin() { $("#app").hidden = true; $("#login").hidden = false; setTimeout(() => $("#pw").focus(), 50); }
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#loginErr").textContent = "";
  try { await api("/api/login", { method: "POST", body: { password: $("#pw").value } }); $("#pw").value = ""; boot(); }
  catch (err) { $("#loginErr").textContent = err.message; }
});

// ── tabs ──
let tab = "status";
function setTab(name) {
  tab = name; store.set("sc_tab", name);
  for (const b of $$(".tabs button")) b.classList.toggle("on", b.dataset.tab === name);
  for (const s of $$(".tab")) s.hidden = s.id !== `tab-${name}`;
  if (name === "status") refresh();
  if (name === "scripts") loadScripts();
  if (name === "term") openTermTab();
}
for (const b of $$(".tabs button")) b.addEventListener("click", () => (b.dataset.go ? (location.href = b.dataset.go) : setTab(b.dataset.tab)));
// after login, go back to the dashboard page that sent us here (/?next=/agent/…)
const nextUrl = () => { const n = new URL(location.href).searchParams.get("next") ?? ""; return /^\/agent(\/|$)/.test(n) ? n : ""; };
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});

// ── status ──
let pollT, last = null;
async function refresh() {
  clearTimeout(pollT);
  try { last = await api("/api/status"); renderStatus(last); setConn(true); }
  catch (e) { if (e.message !== "login required") setConn(false); }
  pollT = setTimeout(refresh, tab === "status" ? 4000 : 6000);
}
// one word for the header: running (green), stuck or starting (amber), stopped (red), no connection (grey)
const IDLE_MIN = 10, START_MIN = 5;
function health(s) {
  if (s.busy) return ["stuck", `${s.busy[0].toUpperCase()}${s.busy.slice(1)} in progress…`];
  if (s.stack === "stopped") return ["stop", "Stopped"];
  if (s.stack === "running") {
    const w = s.kanban?.working ?? [];
    const idle = w.find((x) => x.last_at && Date.now() - x.last_at > IDLE_MIN * 60_000);
    if (idle) return ["stuck", `Stuck: ${idle.key} quiet for ${ago(idle.last_at)}`];
    return ["run", w.length ? `Running · ${w.length} working (${w.map((x) => x.key).join(", ")})` : `Running · ${s.kanban?.paused ? "workers paused" : "idle"}`];
  }
  const since = s.startedAt ? Date.now() - s.startedAt : 0;
  if (s.stack === "starting") return ["stuck", since > START_MIN * 60_000 ? `Stuck: starting for ${ago(s.startedAt)}` : "Starting…"];
  if (!s.model.up) return ["stuck", "Stuck: model server is down"];
  if (!s.harness.up) return ["stuck", "Stuck: agent server is down"];
  return ["stuck", `Stuck: ${s.stack}`];
}
const HDR = { run: "--h-run", stuck: "--h-stuck", stop: "--h-stop", off: "--h-off" };
function setHeader(cls, text) {
  const top = $(".top"); top.className = `top h-${cls}`;
  $("#hdrState").textContent = text;
  const c = getComputedStyle(document.documentElement).getPropertyValue(HDR[cls]).trim();
  document.querySelector('meta[name="theme-color"]').setAttribute("content", c);
}
function setConn(ok) { if (ok && last) setHeader(...health(last)); else if (!ok) setHeader("off", "No connection to the Mac"); }
function renderStatus(s) {
  const st = $("#stackState"); st.textContent = s.stack;
  st.className = "state " + (s.stack === "running" ? "ok" : s.stack === "stopped" ? "bad" : "run");
  $("#modelDot").className = "dot " + (s.model.up ? "ok" : "bad"); $("#modelCtx").textContent = s.model.up && s.model.ctx ? `${Math.round(s.model.ctx / 1000)}K ctx` : "";
  $("#harnessDot").className = "dot " + (s.harness.up ? "ok" : "bad");
  const sel = $("#launcher");
  if (sel.options.length !== s.launchers.length) sel.innerHTML = s.launchers.map((l) => `<option>${esc(l)}</option>`).join("");
  if (document.activeElement !== sel) sel.value = s.launcher;
  $("#autoRestart").checked = s.autoRestart; $("#keepAwake").checked = s.keepAwake;
  const needs = /coder30b/.test(s.launcher) && s.machine?.gpuLimitMb != null && s.machine.gpuLimitMb < 12800;
  $("#gpuWarn").hidden = !needs; $("#gpuNow").textContent = s.machine?.gpuLimitMb || "default";
  const off = s.stack === "stopped" && !s.session;
  for (const b of $$("[data-stack]")) {
    const a = b.dataset.stack;
    b.disabled = !!s.busy || (a === "start" ? !off : a === "restart-server" ? !s.model.up : off && a !== "restart");
  }

  const k = s.kanban;
  $("#kanbanOff").hidden = !!k; $("#kanbanOn").hidden = !k;
  if (k) {
    const run = k.working.length;
    $("#kDone").textContent = k.done; $("#kRun").textContent = run; $("#kBlocked").textContent = k.blocked; $("#kReady").textContent = k.ready;
    const seg = (n, c) => (n ? `<i style="width:${(n / k.total) * 100}%;background:var(${c})"></i>` : "");
    $("#kBar").innerHTML = seg(k.done, "--ok") + seg(run, "--run") + seg(k.blocked, "--bad");
    $("#kSummary").textContent = `${k.done} of ${k.total} cards done · board ${k.board}${k.paused ? " · workers paused" : ""}${k.enabled ? "" : " · kanban off"}`;
    $("#kWorking").innerHTML = k.working.map((w) => `<div class="work"><span class="k">${esc(w.key)} · attempt ${w.attempts}/${w.max}</span><span>${esc(w.title)}</span>${w.last ? `<span class="l">${esc(w.last.slice(0, 160))}${w.last_at ? ` · ${ago(w.last_at)} ago` : ""}</span>` : ""}</div>`).join("");
    $("#kRecent").innerHTML = k.recent.map((r) => `<li><time>${hhmm(r.at)}</time><span><b class="mono">${esc(r.key)}</b> → ${esc(r.to)} ${esc(r.reason).slice(0, 120)}</span></li>`).join("");
  }
  const m = s.machine || {};
  if (m.mem) {
    const t = m.memTotal, parts = [["wired", m.mem.wired, "--accent"], ["active", m.mem.active, "--run"], ["compressed", m.mem.compressed, "--bad"]];
    $("#memBar").innerHTML = parts.map(([, v, c]) => `<i style="width:${(v / t) * 100}%;background:var(${c})"></i>`).join("");
    $("#memLegend").innerHTML = parts.map(([n, v, c]) => `<em style="--c:var(${c})">${n} ${gib(v)}</em>`).join("") + `<span>free ${gib(m.mem.free)} GiB</span>`;
  }
  const up = m.uptime ? `${Math.floor(m.uptime / 86400)}d ${Math.floor((m.uptime % 86400) / 3600)}h` : "–";
  $("#machine").innerHTML = [
    ["Memory free", m.memFreePct != null ? `${m.memFreePct}%` : "–"],
    ["Model process", m.modelRss ? `${gib(m.modelRss)} GiB` : "not running"],
    ["GPU memory limit", m.gpuLimitMb ? `${m.gpuLimitMb} MB` : "default"],
    ["Load", m.load ? m.load.join(" / ") : "–"],
    ["Disk free", m.disk ? `${gib(m.disk.free)} of ${gib(m.disk.total)} GiB` : "–"],
    ["Up", up],
  ].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join("");
  const pw = m.power;
  if (pw) {
    const items = [
      [pw.autorestart, "Turns itself on when power returns"],
      [!!pw.autoLogin, pw.autoLogin ? `Logs in automatically (${pw.autoLogin})` : "Logs in automatically"],
      [pw.service, "This control page starts at login"],
      [s.autoRestart, "stitaP starts again if it was running"],
      [pw.gpuAtBoot, "GPU memory limit set at boot"],
      [pw.sleepOff, "Mac never sleeps"],
    ];
    $("#power").innerHTML = items.map(([ok, t]) => `<li class="${ok ? "yes" : "no"}">${esc(t)}</li>`).join("");
    $("#powerFix").hidden = items.every(([ok]) => ok);
  }
  $("#events").innerHTML = s.events.map((e) => `<li><time>${hhmm(e.at)}</time><span>${esc(e.text)}</span></li>`).join("") || `<li class="muted">Nothing yet</li>`;
}
for (const b of $$("[data-stack]")) b.addEventListener("click", async () => {
  try { await api(`/api/stack/${b.dataset.stack}`, { method: "POST", body: { launcher: $("#launcher").value } }); toast(`${b.dataset.label || b.textContent}: sent`); refresh(); }
  catch (e) { toast(e.message); }
});
for (const b of $$("[data-kanban]")) b.addEventListener("click", async () => {
  try { await api(`/api/kanban/${b.dataset.kanban}`, { method: "POST" }); toast("Done"); refresh(); } catch (e) { toast(e.message); }
});
$("#launcher").addEventListener("change", () => api("/api/settings", { method: "POST", body: { launcher: $("#launcher").value } }).catch((e) => toast(e.message)));
$("#autoRestart").addEventListener("change", (e) => api("/api/settings", { method: "POST", body: { autoRestart: e.target.checked } }).catch((er) => toast(er.message)));
$("#keepAwake").addEventListener("change", (e) => api("/api/settings", { method: "POST", body: { keepAwake: e.target.checked } }).catch((er) => toast(er.message)));
for (const b of $$("[data-open-term]")) b.addEventListener("click", () => { termName = b.dataset.openTerm; setTab("term"); });
for (const b of $$("[data-run-script]")) b.addEventListener("click", () => runScript(b.dataset.runScript));

// ── terminal ──
let term, fit, ws, termName = store.get("sc_term", "main"), wantOpen = false, retry = 0, ctrl = false;
let fontSize = Number(store.get("sc_font", "13")) || 13;
function ensureTerm() {
  if (term) return;
  term = new Terminal({ fontSize, fontFamily: 'ui-monospace, "SF Mono", Menlo, "Roboto Mono", monospace', cursorBlink: true, scrollback: 2000, allowProposedApi: false,
    theme: { background: "#11181a", foreground: "#d7e3e1", cursor: "#3fb6bd", selectionBackground: "#2c4a4d" } });
  fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open($("#term"));
  term.onData((d) => {
    if (ctrl && d.length === 1) { const c = d.toUpperCase().charCodeAt(0); if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64); setCtrl(false); }
    send(d);
  });
  // swipe to scroll: tmux has mouse mode on, so send wheel events it understands
  let y0 = null, acc = 0;
  const el = $("#term");
  el.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; acc = 0; }, { passive: true, capture: true });
  el.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    const y = e.touches[0].clientY; acc += y - y0; y0 = y;
    const step = 18;
    while (Math.abs(acc) >= step) { send(acc > 0 ? "\x1b[<64;5;5M" : "\x1b[<65;5;5M"); acc += acc > 0 ? -step : step; }
    e.preventDefault(); e.stopPropagation();
  }, { passive: false, capture: true });
  el.addEventListener("touchend", () => (y0 = null), { capture: true });
  const refit = () => { if (tab !== "term" || !term) return; try { fit.fit(); } catch {} sendSize(); };
  window.addEventListener("resize", refit);
  window.visualViewport?.addEventListener("resize", refit);
  new ResizeObserver(refit).observe(el);
}
function send(d) { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "i", d })); }
function sendSize() { if (ws?.readyState === 1 && term) ws.send(JSON.stringify({ t: "r", c: term.cols, r: term.rows })); }
function connect() {
  ensureTerm();
  try { ws?.close(); } catch {}
  try { fit.fit(); } catch {}
  term.reset();
  term.write(`\x1b[90mconnecting to ${termName}…\x1b[0m\r\n`);
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const sock = new WebSocket(`${proto}://${location.host}/ws/term?s=${encodeURIComponent(termName)}&c=${term.cols}&r=${term.rows}`);
  sock.binaryType = "arraybuffer"; ws = sock;
  sock.onopen = () => { retry = 0; sendSize(); if (window.matchMedia("(pointer: fine)").matches) term.focus(); };
  sock.onmessage = (e) => term.write(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
  sock.onclose = () => {
    if (ws !== sock) return;
    if (wantOpen && tab === "term") { term.write("\r\n\x1b[90m[disconnected; reconnecting]\x1b[0m\r\n"); setTimeout(() => { if (ws === sock && tab === "term") connect(); }, Math.min(10000, 1000 * 2 ** retry++)); }
  };
}
async function loadTerms(select) {
  const { terms, dirs } = await api("/api/terms");
  if (select && !terms.some((t) => t.name === select)) terms.push({ name: select, cmd: "new" });
  $("#termPick").innerHTML = terms.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}${t.cmd ? ` · ${esc(t.cmd)}` : ""}</option>`).join("");
  $("#termPick").value = select ?? termName;
  const dsel = $("#termDir"), keep = dsel.value || store.get("sc_dir", "");
  dsel.innerHTML = dirs.map((d) => `<option>${esc(d)}</option>`).join(""); if (dirs.includes(keep)) dsel.value = keep;
}
async function openTermTab() {
  wantOpen = true;
  try { await loadTerms(termName); } catch {}
  store.set("sc_term", termName);
  connect();
}
function attach(name) { termName = name; store.set("sc_term", name); loadTerms(name).catch(() => {}); connect(); }
$("#termPick").addEventListener("change", (e) => attach(e.target.value));
const newDir = () => $("#termDirText").value.trim() || $("#termDir").value;
$("#termDir").addEventListener("change", (e) => store.set("sc_dir", e.target.value));
$("#newShell").addEventListener("click", async () => { try { const { name } = await api("/api/terms", { method: "POST", body: { kind: "shell", cwd: newDir() } }); attach(name); } catch (e) { toast(e.message); } });
$("#newClaude").addEventListener("click", async () => {
  const dir = newDir(), base = (dir.split("/").filter(Boolean).pop() || "home").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
  try { const { name } = await api("/api/terms", { method: "POST", body: { kind: "claude", cwd: dir, name: `claude-${base}` } }); attach(name); } catch (e) { toast(e.message); }
});
$("#termMore").addEventListener("click", () => { $("#termMenu").hidden = !$("#termMenu").hidden; setTimeout(() => { try { fit.fit(); sendSize(); } catch {} }, 50); });
$("#killTerm").addEventListener("click", async () => {
  try { await api(`/api/terms/${encodeURIComponent(termName)}`, { method: "DELETE" }); toast(`Ended ${termName}`); termName = "main"; $("#termMenu").hidden = true; attach("main"); } catch (e) { toast(e.message); }
});
const setFont = (n) => { fontSize = Math.max(9, Math.min(22, n)); store.set("sc_font", String(fontSize)); if (term) { term.options.fontSize = fontSize; try { fit.fit(); } catch {} sendSize(); } };
$("#fontUp").addEventListener("click", () => setFont(fontSize + 1));
$("#fontDown").addEventListener("click", () => setFont(fontSize - 1));
const KEYS = { esc: "\x1b", tab: "\t", stab: "\x1b[Z", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", "^c": "\x03", "^d": "\x04", enter: "\r", pgup: "\x1b[5~", pgdn: "\x1b[6~" };
function setCtrl(on) { ctrl = on; $("#ctrlKey").classList.toggle("on", on); }
$("#keys").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.mod === "ctrl") return setCtrl(!ctrl);
  if (b.dataset.k) send(KEYS[b.dataset.k]);
  if (b.dataset.t) { let t = b.dataset.t; if (ctrl) { setCtrl(false); } send(t); }
});
// prevent the key row from stealing focus (keeps the phone keyboard open)
$("#keys").addEventListener("mousedown", (e) => e.preventDefault());
$("#cmdForm").addEventListener("submit", (e) => {
  e.preventDefault();
  let v = $("#cmd").value;
  if (ctrl && v.length === 1) { const c = v.toUpperCase().charCodeAt(0); setCtrl(false); $("#cmd").value = ""; return send(String.fromCharCode(c - 64)); }
  send(v); setTimeout(() => send("\r"), 30); $("#cmd").value = "";
});

// ── scripts ──
let scriptList = [];
async function loadScripts() {
  try {
    const { scripts, runs } = await api("/api/scripts"); scriptList = scripts;
    $("#scripts").innerHTML = scripts.map((s) => `<li><span class="n">${esc(s.name)}${s.mode === "terminal" ? '<span class="tag">terminal</span>' : ""}</span>
      <span class="acts"><button class="btn small primary" data-run="${esc(s.id)}">Run</button><button class="btn small" data-edit="${esc(s.id)}">Edit</button></span>
      <code>${esc(s.cmd)}${s.cwd ? `\n  in ${esc(s.cwd)}` : ""}</code></li>`).join("") || `<li class="muted">No scripts yet</li>`;
    $("#runs").innerHTML = runs.map((r) => `<li data-log="${esc(r.id)}" style="cursor:pointer"><time>${hhmm(r.startedAt)}</time><span>${esc(r.name)} <span class="runs-st st-${r.status}">${r.status}${r.code != null && r.status !== "ok" ? ` (${esc(r.code)})` : ""}</span></span></li>`).join("") || `<li class="muted">No runs yet</li>`;
  } catch (e) { if (e.message !== "login required") toast(e.message); }
}
$("#scripts").addEventListener("click", (e) => {
  const r = e.target.closest("[data-run]"), ed = e.target.closest("[data-edit]");
  if (r) runScript(r.dataset.run);
  if (ed) editScript(scriptList.find((s) => s.id === ed.dataset.edit));
});
$("#runs").addEventListener("click", (e) => { const li = e.target.closest("[data-log]"); if (li) openLog(li.dataset.log); });
async function runScript(id) {
  try {
    const r = await api(`/api/scripts/${encodeURIComponent(id)}/run`, { method: "POST" });
    if (r.terminal) { termName = r.terminal; setTab("term"); } else { openLog(r.run.id, r.run.name); loadScripts(); }
  } catch (e) { toast(e.message); }
}
function editScript(s) {
  const f = $("#scriptForm"); f.hidden = false;
  $("#sId").value = s?.id ?? ""; $("#sName").value = s?.name ?? ""; $("#sCmd").value = s?.cmd ?? ""; $("#sCwd").value = s?.cwd ?? "";
  for (const r of $$('input[name="sMode"]')) r.checked = r.value === (s?.mode ?? "job");
  let del = $("#delScript");
  if (s && !del) { del = document.createElement("button"); del.type = "button"; del.id = "delScript"; del.className = "btn danger"; del.textContent = "Delete"; del.dataset.confirm = "Delete this script?"; f.querySelector(".btn-row").append(del);
    del.addEventListener("click", async () => { try { await api(`/api/scripts/${encodeURIComponent($("#sId").value)}`, { method: "DELETE" }); f.hidden = true; loadScripts(); } catch (er) { toast(er.message); } }); }
  if (del) del.hidden = !s;
  $("#sName").focus();
}
$("#addScript").addEventListener("click", () => editScript(null));
$("#cancelScript").addEventListener("click", () => ($("#scriptForm").hidden = true));
$("#scriptForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/scripts", { method: "POST", body: { id: $("#sId").value, name: $("#sName").value, cmd: $("#sCmd").value, cwd: $("#sCwd").value, mode: $('input[name="sMode"]:checked').value } });
    $("#scriptForm").hidden = true; toast("Saved"); loadScripts();
  } catch (er) { toast(er.message); }
});

// run log viewer
let logT, logId;
function openLog(id, name) {
  logId = id; $("#logView").hidden = false; $("#logText").textContent = ""; $("#logTitle").textContent = name || "Run output";
  let from = 0;
  const tick = async () => {
    if (logId !== id) return;
    try {
      const r = await api(`/api/runs/${id}/log?from=${from}`);
      if (r.text) { const pre = $("#logText"), atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30; pre.textContent += stripAnsi(r.text); if (atEnd) pre.scrollTop = pre.scrollHeight; }
      from = r.size;
      const st = r.run?.status ?? "?";
      $("#logTitle").textContent = r.run?.name ?? name ?? "Run output";
      $("#logState").textContent = st; $("#logState").className = "pill " + (st === "ok" ? "ok" : st === "running" ? "run" : "bad");
      $("#logStop").hidden = st !== "running";
      if (st === "running") logT = setTimeout(tick, 1000); else loadScripts();
    } catch (e) { toast(e.message); }
  };
  clearTimeout(logT); tick();
}
$("#logClose").addEventListener("click", () => { logId = null; clearTimeout(logT); $("#logView").hidden = true; });
$("#logStop").addEventListener("click", () => api(`/api/runs/${logId}/stop`, { method: "POST" }).catch((e) => toast(e.message)));

// settings
$("#menuBtn").addEventListener("click", () => ($("#menu").hidden = false));
$("#menuClose").addEventListener("click", () => ($("#menu").hidden = true));
$("#logout").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }).catch(() => {}); location.reload(); });
$("#pwForm").addEventListener("submit", async (e) => {
  e.preventDefault(); const m = $("#pwMsg");
  try { await api("/api/password", { method: "POST", body: { current: $("#pwCur").value, next: $("#pwNew").value } }); m.textContent = "Password changed. Other phones are logged out."; m.className = "small st-ok"; e.target.reset(); }
  catch (er) { m.textContent = er.message; m.className = "small err"; }
});

// reconnect the terminal when the phone comes back to the page
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (tab === "term" && ws?.readyState !== 1) connect();
  refresh();
});

async function boot() {
  try { await api("/api/status"); } catch { return; }
  if (nextUrl()) { location.replace(nextUrl()); return; }
  $("#login").hidden = true; $("#app").hidden = false;
  const want = new URL(location.href).searchParams.get("tab");
  setTab(["status", "term", "scripts"].includes(want) ? want : store.get("sc_tab", "status"));
  if (tab !== "status") refresh();
}
boot();
