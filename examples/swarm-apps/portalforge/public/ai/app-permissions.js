// US0321: Frontend for client app permission management
// Handles granting and revoking agent permissions for client apps.

const API_BASE = '/api/ai';

// State
let currentAppId = null;
let apps = [];
let permissions = [];
let agents = [];

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  // Get app ID from URL query parameter
  const urlParams = new URLSearchParams(window.location.search);
  currentAppId = urlParams.get('id');

  if (!currentAppId) {
    const selectAppSection = document.getElementById('select-app-section');
    if (selectAppSection) {
      selectAppSection.innerHTML = `
        <p class="error">No app ID specified. <a href="/ai/apps.html">Go to apps list</a></p>
      `;
    }
    return;
  }

  // Load apps for the dropdown
  loadApps();
  // Load permissions for the current app
  loadPermissions();
  // Load available agents
  loadAgents();

  setupEventListeners();
});

function setupEventListeners() {
  const appSelect = document.getElementById('app-select');
  if (appSelect) {
    appSelect.addEventListener('change', handleAppSelect);
  }

  const permissionForm = document.getElementById('permission-form');
  if (permissionForm) {
    permissionForm.addEventListener('submit', handleGrantPermission);
  }
}

async function loadApps() {
  try {
    const response = await fetch(`${API_BASE}/apps`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const data = await response.json();
    apps = data.apps || [];
    renderAppSelect();
  } catch (err) {
    console.error('Failed to load apps:', err);
  }
}

function renderAppSelect() {
  const select = document.getElementById('app-select');
  if (!select) return;

  // Set current app as selected
  select.innerHTML = '';
  apps.forEach(app => {
    const option = document.createElement('option');
    option.value = app.id;
    option.textContent = app.name;
    if (app.id === currentAppId) {
      option.selected = true;
    }
    select.appendChild(option);
  });

  // Show permissions section if app is selected
  const permissionsSection = document.getElementById('permissions-section');
  if (currentAppId && permissionsSection) {
    permissionsSection.style.display = 'block';
  }
}

async function handleAppSelect(e) {
  const newAppId = e.target.value;
  if (newAppId) {
    currentAppId = newAppId;
    await loadPermissions();
    const permissionsSection = document.getElementById('permissions-section');
    if (permissionsSection) {
      permissionsSection.style.display = 'block';
    }
  }
}

async function loadPermissions() {
  if (!currentAppId) return;

  try {
    const response = await fetch(`${API_BASE}/apps/${currentAppId}/permissions`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const data = await response.json();
    permissions = data.permissions || [];
    renderPermissions();
  } catch (err) {
    console.error('Failed to load permissions:', err);
    const container = document.getElementById('permissions-container');
    if (container) {
      container.innerHTML = `<p class="error">Error loading permissions: ${escapeHtml(err.message)}</p>`;
    }
  }
}

function renderPermissions() {
  const container = document.getElementById('permissions-container');
  if (!container) return;

  if (permissions.length === 0) {
    container.innerHTML = `
      <section class="empty-state" aria-label="No permissions configured">
        <h2>No permissions configured</h2>
        <p>Grant permissions to agents to allow them to explore this app.</p>
      </section>
    `;
    return;
  }

  container.innerHTML = '';

  for (const perm of permissions) {
    const card = createPermissionCard(perm);
    container.appendChild(card);
  }
}

function createPermissionCard(perm) {
  const div = document.createElement('section');
  div.className = 'tool-card';
  div.dataset.permissionId = perm.id;

  const revokeBtn = document.createElement('button');
  revokeBtn.type = 'button';
  revokeBtn.textContent = 'Revoke';
  revokeBtn.className = 'delete-btn';
  revokeBtn.dataset.permissionId = perm.id;
  revokeBtn.addEventListener('click', () => revokePermission(perm.id));

  div.innerHTML = `
    <h2 style="margin: 0 0 0.5rem 0;">${escapeHtml(perm.agentId)}</h2>
    <p style="margin: 0 0 0.75rem 0; font-size: 0.875rem;">
      <strong>Allowed Hosts:</strong> ${perm.allowedHosts.length > 0 ? perm.allowedHosts.map(h => `<code>${escapeHtml(h)}</code>`).join(', ') : '<em>none</em>'}
    </p>
    <p style="margin: 0 0 0.5rem 0; font-size: 0.875rem;">
      <strong>Permissions:</strong>
      <span style="background: #e5e7eb; padding: 0.125rem 0.5rem; border-radius: 0.25rem; font-size: 0.75rem; margin-left: 0.5rem;">
        ${perm.maySignIn ? 'Sign-in ✓' : 'Sign-in ✗'}
      </span>
      <span style="background: #e5e7eb; padding: 0.125rem 0.5rem; border-radius: 0.25rem; font-size: 0.75rem; margin-left: 0.5rem;">
        Write ${perm.mayWrite ? '✓' : '✗'}
      </span>
    </p>
    <div style="margin-top: 0.5rem;">
      ${revokeBtn.outerHTML}
    </div>
  `;

  return div;
}

async function loadAgents() {
  try {
    const response = await fetch(`${API_BASE}/agents`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const data = await response.json();
    agents = data.agents || [];
    renderAgentSelect();
  } catch (err) {
    console.error('Failed to load agents:', err);
  }
}

function renderAgentSelect() {
  const select = document.getElementById('agent-select');
  if (!select) return;

  select.innerHTML = '';
  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = 'Select an agent...';
  select.appendChild(defaultOption);

  agents.forEach(agent => {
    const option = document.createElement('option');
    option.value = agent.id;
    option.textContent = agent.name;
    select.appendChild(option);
  });
}

async function handleGrantPermission(e) {
  e.preventDefault();

  const form = e.target;
  const formData = new FormData(form);

  const permissionData = {
    agentId: formData.get('agentId'),
    allowedHosts: formData.get('allowedHosts')?.split(',').map(h => h.trim()).filter(h => h) || [],
    maySignIn: formData.get('maySignIn') === 'on',
    mayWrite: formData.get('mayWrite') === 'on',
  };

  if (!permissionData.agentId) {
    alert('Please select an agent');
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/apps/${currentAppId}/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(permissionData),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    const data = await response.json();
    permissions.push(data.permission);
    renderPermissions();

    // Reset form
    form.reset();

    alert('Permission granted successfully!');
  } catch (err) {
    console.error('Failed to grant permission:', err);
    alert(`Error: ${err.message}`);
  }
}

async function revokePermission(permissionId) {
  if (!confirm('Are you sure you want to revoke this permission?')) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/apps/${currentAppId}/permissions/${permissionId}`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    permissions = permissions.filter(p => p.id !== permissionId);
    renderPermissions();
  } catch (err) {
    console.error('Failed to revoke permission:', err);
    alert(`Error: ${err.message}`);
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, tag => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[tag]));
}

// Export for testing
export { loadApps, loadPermissions, loadAgents, createPermissionCard, escapeHtml };