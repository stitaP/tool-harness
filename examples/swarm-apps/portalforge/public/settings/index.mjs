// US0268: Browser module for the owner administration tabs.
const API = '/settings/api';
const state = { plainKey: null };

function byId(id) { return document.getElementById(id); }
function status(message, error = false) {
  const node = byId('settings-status');
  node.textContent = message;
  node.classList.toggle('is-error', error);
}

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function selectTab(name) {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(`${tab.dataset.tab}-panel`).hidden = !selected;
  }
}

async function loadKeys() {
  const { keys } = await request('/keys');
  const host = byId('api-keys-list');
  host.replaceChildren();
  if (!keys.length) host.append(element('p', 'No API keys yet.'));
  for (const key of keys) {
    const row = element('article', '');
    row.className = 'settings-row';
    row.append(element('strong', key.name), element('code', key.prefix), element('span', `${key.usage_count} uses`));
    if (key.revoked) row.append(element('span', 'Revoked'));
    else {
      const button = element('button', 'Revoke');
      button.type = 'button';
      button.addEventListener('click', async () => {
        try {
          await request(`/keys/${encodeURIComponent(key.id)}/revoke`, { method: 'POST', body: '{}' });
          status(`Revoked ${key.name}.`);
          await loadKeys();
        } catch (error) { status(error.message, true); }
      });
      row.append(button);
    }
    host.append(row);
  }
}

async function loadAccounts() {
  const { accounts } = await request('/accounts');
  const host = byId('accounts-list');
  host.replaceChildren();
  for (const account of accounts) {
    const row = element('article');
    row.className = 'settings-row';
    row.append(element('strong', account.email));
    const select = element('select');
    select.setAttribute('aria-label', `Role for ${account.email}`);
    for (const role of ['owner', 'writer', 'reader']) {
      const option = element('option', role);
      option.value = role;
      option.selected = role === account.role;
      select.append(option);
    }
    const button = element('button', 'Save role');
    button.type = 'button';
    button.addEventListener('click', async () => {
      try {
        await request(`/accounts/${encodeURIComponent(account.id)}/role`, { method: 'POST', body: JSON.stringify({ role: select.value }) });
        status(`Updated ${account.email} to ${select.value}.`);
        await loadAccounts();
      } catch (error) { status(error.message, true); }
    });
    row.append(select, button);
    host.append(row);
  }
}

async function loadPlans() {
  const { plans } = await request('/plans');
  const host = byId('plans-list');
  host.replaceChildren();
  for (const plan of plans) {
    const form = element('form');
    form.className = 'settings-row plan-row';
    form.append(element('strong', plan.name), element('code', plan.id));
    const rpm = element('input');
    rpm.type = 'number'; rpm.min = '1'; rpm.value = String(plan.rpm); rpm.required = true;
    rpm.setAttribute('aria-label', `${plan.name} requests per minute`);
    const rpd = element('input');
    rpd.type = 'number'; rpd.min = '1'; rpd.value = String(plan.rpd); rpd.required = true;
    rpd.setAttribute('aria-label', `${plan.name} requests per day`);
    const save = element('button', 'Save limits'); save.type = 'submit';
    form.append(rpm, rpd, save);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await request('/plans', { method: 'POST', body: JSON.stringify({ id: plan.id, name: plan.name, rpm: Number(rpm.value), rpd: Number(rpd.value) }) });
        status(`Saved ${plan.name} limits.`);
        await loadPlans();
      } catch (error) { status(error.message, true); }
    });
    host.append(form);
  }
}

async function refresh() {
  try { await Promise.all([loadKeys(), loadAccounts(), loadPlans()]); }
  catch (error) { status(error.message, true); }
}

export function initSettings() {
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  }
  byId('create-key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await request('/keys', { method: 'POST', body: JSON.stringify({ name: byId('key-name').value }) });
      state.plainKey = data.plainKey;
      byId('plain-key').textContent = data.plainKey;
      byId('new-key').hidden = false;
      byId('key-name').value = '';
      status('API key created. Copy it now; it is shown only once.');
      await loadKeys();
    } catch (error) { status(error.message, true); }
  });
  byId('copy-key').addEventListener('click', async () => {
    if (!state.plainKey) return;
    try { await navigator.clipboard.writeText(state.plainKey); status('API key copied.'); }
    catch { status('Select the key and copy it manually.', true); }
  });
  byId('create-plan-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await request('/plans', { method: 'POST', body: JSON.stringify({ id: byId('plan-id').value, name: byId('plan-name').value, rpm: Number(byId('plan-rpm').value), rpd: Number(byId('plan-rpd').value) }) });
      event.target.reset();
      status('Rate plan saved.');
      await loadPlans();
    } catch (error) { status(error.message, true); }
  });
  selectTab('api-keys');
  refresh();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSettings, { once: true });
  else initSettings();
}
