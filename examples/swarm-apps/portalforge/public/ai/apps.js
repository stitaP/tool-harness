// US0321: Frontend for client app registration and management
// Handles listing, creating, and deleting client apps with owner-only access.

const API_BASE = '/api/ai';

// State
let apps = [];

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  loadApps();
  setupEventListeners();
});

function setupEventListeners() {
  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    registerForm.addEventListener('submit', handleRegisterApp);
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
    renderApps();
  } catch (err) {
    console.error('Failed to load apps:', err);
    const container = document.getElementById('apps-container');
    if (container) {
      container.innerHTML = `<p class="error">Error loading apps: ${escapeHtml(err.message)}</p>`;
    }
  }
}

function renderApps() {
  const container = document.getElementById('apps-container');
  if (!container) return;

  if (apps.length === 0) {
    container.innerHTML = `
      <section class="empty-state" aria-label="No apps registered">
        <h2>No apps registered</h2>
        <p>Register your first client app above to get started.</p>
      </section>
    `;
    return;
  }

  container.innerHTML = '';

  for (const app of apps) {
    const card = createAppCard(app);
    container.appendChild(card);
  }
}

function createAppCard(app) {
  const div = document.createElement('section');
  div.className = 'tool-card';
  div.dataset.appId = app.id;

  const actions = [];

  // View permissions button
  const viewPermBtn = document.createElement('a');
  viewPermBtn.href = `/ai/app-permissions.html?id=${encodeURIComponent(app.id)}`;
  viewPermBtn.textContent = 'Manage Permissions';
  viewPermBtn.className = 'suite-link';
  viewPermBtn.style.marginRight = '0.5rem';
  actions.push(viewPermBtn);

  // Delete button
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.textContent = 'Delete';
  deleteBtn.className = 'delete-btn';
  deleteBtn.dataset.appId = app.id;
  deleteBtn.addEventListener('click', () => deleteApp(app.id));
  actions.push(deleteBtn);

  div.innerHTML = `
    <h2 style="margin: 0 0 0.5rem 0;">${escapeHtml(app.name)}</h2>
    <p style="margin: 0 0 0.75rem 0; color: var(--color-muted); font-size: 0.875rem;">
      <code style="background: #f3f4f6; padding: 0.125rem 0.25rem; border-radius: 0.25rem;">${escapeHtml(app.id)}</code>
    </p>
    <p style="margin: 0 0 0.5rem 0; font-size: 0.875rem;">
      <strong>Base URL:</strong> <a href="${escapeHtml(app.baseUrl)}" target="_blank" rel="noopener">${escapeHtml(app.baseUrl)}</a>
    </p>
    ${app.demoUsername ? `<p style="margin: 0 0 0.25rem 0; font-size: 0.875rem;"><strong>Demo User:</strong> ${escapeHtml(app.demoUsername)}</p>` : ''}
    <div style="display: flex; gap: 0.5rem; margin-top: 0.5rem;">
      ${actions.map(a => a.outerHTML).join('')}
    </div>
  `;

  return div;
}

async function handleRegisterApp(e) {
  e.preventDefault();

  const form = e.target;
  const formData = new FormData(form);

  const appData = {
    name: formData.get('name')?.trim() || formData.get('baseUrl')?.trim(),
    baseUrl: formData.get('baseUrl')?.trim(),
  };

  // Handle demo credentials
  const demoUsername = formData.get('demoUsername')?.trim();
  const demoPassword = formData.get('demoPassword')?.trim();
  if (demoUsername || demoPassword) {
    appData.demoUsername = demoUsername || null;
    appData.demoPassword = demoPassword || null;
  }

  // Handle OpenAPI file upload
  const openapiFile = formData.get('openapi')?.files?.[0];
  if (openapiFile) {
    // For now, just note that file upload is supported
    // In a real implementation, this would upload to the media library
    console.log('OpenAPI file selected:', openapiFile.name);
  }

  try {
    const response = await fetch(`${API_BASE}/apps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(appData),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    const data = await response.json();
    apps.unshift(data.app);
    renderApps();

    // Reset form
    form.reset();

    // Show success message
    alert('App registered successfully!');
  } catch (err) {
    console.error('Failed to register app:', err);
    alert(`Error: ${err.message}`);
  }
}

async function deleteApp(appId) {
  if (!confirm('Are you sure you want to delete this app? This will also delete all its permissions.')) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/apps/${appId}`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    apps = apps.filter(a => a.id !== appId);
    renderApps();
  } catch (err) {
    console.error('Failed to delete app:', err);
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
export { loadApps, createAppCard, escapeHtml };