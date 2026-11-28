// DineFlow Team — one installable app shell; each staff member sees the app for
// their role (owner, manager, cashier, waiter, head_chef, cook, store_keeper,
// rider). The customer side is public and never logs in.
// REUSE FIRST: adapted from the owner's earlier project
// <tool-harness>/examples/oat-and-ember-bakes/apps/console/public/m/m.js
// (login/registration view, first account = owner, owner approval, role app
// selection) and .../public/m/sw.js (offline shell cache).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let ME = null, ROLES = {}, FIRST = false, authMode = 'in', installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' }).catch(() => {});

function toast(m, k = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + k;
  t.textContent = m;
  $('#toast').appendChild(t);
  setTimeout(() => t.remove(), k === 'err' ? 4800 : 2600);
}
async function req(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
async function boot() {
  const me = await req('auth/me');
  ROLES = me.roles || {};
  FIRST = !!me.firstRun;
  ME = me.user || null;
  render();
}

// ---------- login and registration ----------
function loginView() {
  const reg = authMode === 'up' || FIRST;
  return `<div class="login"><div><h1>DineFlow Team</h1><p class="muted">The staff app for every role at the restaurant.</p></div>
  ${FIRST ? '<div class="note info">No accounts yet. The first account you create is the <b>owner</b> account.</div>' : `<div class="seg"><button id="segIn" class="${reg ? '' : 'on'}">Sign in</button><button id="segUp" class="${reg ? 'on' : ''}">Register</button></div>`}
  <div class="form">${reg ? '<label>Your name<input id="aName" autocomplete="name"></label>' : ''}
    <label>Mobile number or email<input id="aLogin" autocomplete="username" inputmode="email"></label>
    <label>Password${reg ? ' (at least 8 characters)' : ''}<input id="aPass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
    ${reg && !FIRST ? `<label>Your role<select id="aRole">${Object.entries(ROLES).filter(([k]) => k !== 'owner' && k !== 'customer').map(([k, r]) => `<option value="${k}">${esc(r.label)} — ${esc(r.app)}</option>`).join('')}</select></label>` : ''}
    <button class="btn pri wide" id="aGo">${reg ? 'Create account' : 'Sign in'}</button>
    ${reg && !FIRST ? '<p class="small muted">The owner approves new accounts before they can sign in.</p>' : ''}</div></div>`;
}
function wireLogin() {
  if ($('#segIn')) { $('#segIn').onclick = () => { authMode = 'in'; render(); }; $('#segUp').onclick = () => { authMode = 'up'; render(); }; }
  $('#aGo').onclick = async () => {
    const reg = authMode === 'up' || FIRST;
    if (reg) {
      const j = await req('auth/register', { name: $('#aName').value, login: $('#aLogin').value, password: $('#aPass').value, role: $('#aRole')?.value });
      if (!j.ok) return toast(j.error, 'err');
      if (j.user.status === 'pending') { authMode = 'in'; render(); return toast(`Account created. The owner will approve your ${esc(ROLES[j.user.role]?.label ?? j.user.role)} account.`, 'ok'); }
      FIRST = false;
    }
    const j = await req('auth/login', { login: $('#aLogin').value, password: $('#aPass').value });
    if (!j.ok) return toast(j.error, 'err');
    ME = j.user;
    toast(`Welcome, ${esc(ME.name)}`, 'ok');
    render();
  };
}

// ---------- role app ----------
function appView() {
  const role = ME.role;
  const def = ROLES[role] || {};
  const app = def.app || role;
  return `<div class="card"><h2>${esc(def.label || role)} app</h2>
  <p class="muted">Signed in as <b>${esc(ME.name)}</b> (${esc(def.label || role)}). Your installable app: <b>/${esc(app)}/</b>.</p>
  <p class="small muted">${esc(def.description || '')}</p>
  ${role === 'owner' || role === 'manager' ? `<button class="btn" id="manageBtn">Accounts and roles</button><div id="users"></div>` : ''}
  <button class="btn" id="logoutBtn">Sign out</button></div>`;
}
async function wireApp() {
  $('#logoutBtn').onclick = async () => { await req('auth/logout'); ME = null; render(); };
  const mb = $('#manageBtn');
  if (mb) mb.onclick = async () => {
    const j = await fetch('/api/users').then((r) => r.json());
    if (!j.ok) return toast(j.error, 'err');
    $('#users').innerHTML = `<h3>Accounts</h3>` + j.users.map((u) => `<div class="row small"><span>${esc(u.name)} (${esc(u.login)})</span><span class="sp"></span><span class="badge ${u.status === 'active' ? 'ok' : 'warn'}">${esc(u.status)}</span><span>${esc(ROLES[u.role]?.label ?? u.role)}</span></div>`).join('');
  };
}

function render() {
  const app = $('#app');
  if (!ME) { app.innerHTML = loginView(); wireLogin(); return; }
  app.innerHTML = appView();
  wireApp();
}

boot();
