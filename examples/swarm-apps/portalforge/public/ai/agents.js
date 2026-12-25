// US0314: Frontend for AI agents management
// Handles CRUD operations and test connection with loading states.

const API_BASE = '/api/ai';

// DOM Elements
const addAgentBtn = document.getElementById('add-agent-btn');
const addAgentDialog = document.getElementById('add-agent-dialog');
const addAgentForm = document.getElementById('add-agent-form');
const dialogCancel = document.getElementById('dialog-cancel');
const agentsContainer = document.getElementById('agents-container');
const testConnectionDialog = document.getElementById('test-connection-dialog');
const testResult = document.getElementById('test-result');
const modelsList = document.getElementById('models-list');
const testClose = document.getElementById('test-close');

// Type field visibility
const agentType = document.getElementById('agent-type');
const nvidiaFields = document.getElementById('nvidia-fields');
const openrouterFields = document.getElementById('openrouter-fields');
const customFields = document.getElementById('custom-fields');

// State
let agents = [];

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  loadAgents();
  setupEventListeners();
});

function setupEventListeners() {
  // Dialog events
  addAgentBtn.addEventListener('click', () => {
    addAgentDialog.showModal();
    resetForm();
  });

  dialogCancel.addEventListener('click', () => {
    addAgentDialog.close();
  });

  addAgentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    await handleCreateAgent();
  });

  agentType.addEventListener('change', toggleTypeFields);

  // Test connection dialog
  testClose.addEventListener('click', () => {
    testConnectionDialog.close();
  });
}

function toggleTypeFields() {
  const type = agentType.value;
  nvidiaFields.style.display = type === 'nvidia' ? 'block' : 'none';
  openrouterFields.style.display = type === 'openrouter' ? 'block' : 'none';
  customFields.style.display = type === 'custom' ? 'block' : 'none';
}

function resetForm() {
  addAgentForm.reset();
  toggleTypeFields();
  // Set default model based on type
  const type = agentType.value;
  if (type === 'nvidia') {
    document.querySelector('#nvidia-fields input[name="model"]').value = 'nvidia/llama-3.1';
  } else if (type === 'openrouter') {
    document.querySelector('#openrouter-fields input[name="model"]').value = 'anthropic/claude-3.5-sonnet';
  }
}

async function loadAgents() {
  try {
    const response = await fetch(`${API_BASE}/agents`);
    const data = await response.json();
    agents = data.agents || [];
    renderAgents();
  } catch (err) {
    console.error('Failed to load agents:', err);
  }
}

function renderAgents() {
  agentsContainer.innerHTML = '';

  if (agents.length === 0) {
    agentsContainer.innerHTML = `
      <section class="empty-state" aria-label="No agents configured">
        <h2>No agents configured</h2>
        <p>Click "Add Agent" to configure your first API provider.</p>
      </section>
    `;
    return;
  }

  for (const agent of agents) {
    const card = createAgentCard(agent);
    agentsContainer.appendChild(card);
  }
}

function createAgentCard(agent) {
  const div = document.createElement('section');
  div.className = 'tool-card';
  div.dataset.agentId = agent.id;

  const usagePercent = agent.tokenBudget > 0 
    ? Math.min(100, Math.round((agent.usage || 0) / agent.tokenBudget * 100))
    : 0;

  div.innerHTML = `
    <h2 style="margin: 0 0 .5rem 0;">${escapeHtml(agent.name)}</h2>
    <p style="margin: 0 0 .75rem 0; color: var(--color-muted); font-size: .875rem;">
      <span style="background: #eff6ff; padding: .125rem .5rem; border-radius: .25rem; font-size: .75rem;">${escapeHtml(agent.type)}</span>
    </p>
    
    <div style="margin-bottom: .75rem;">
      <p style="margin: 0 0 .25rem 0; font-size: .875rem;"><strong>Model:</strong> ${escapeHtml(agent.model || 'N/A')}</p>
      <p style="margin: 0 0 .25rem 0; font-size: .875rem;"><strong>Context:</strong> ${agent.contextLimit || 4096}</p>
      <p style="margin: 0 0 .5rem 0; font-size: .875rem;"><strong>Token Budget:</strong> ${formatTokens(agent.tokenBudget || 100000)}</p>
    </div>

    <div style="margin-bottom: 1rem;">
      <div style="display: flex; align-items: center; gap: .5rem; margin-bottom: .25rem;">
        <span style="font-size: .75rem; color: var(--color-muted);">Usage</span>
        <span style="font-size: .75rem; font-weight: 600;">${formatTokens(agent.usage || 0)} / ${formatTokens(agent.tokenBudget || 100000)}</span>
      </div>
      <div style="background: #e5e7eb; border-radius: .5rem; height: .5rem; overflow: hidden;">
        <div style="width: ${usagePercent}%; background: ${usagePercent > 90 ? '#ef4444' : usagePercent > 75 ? '#f59e0b' : '#2563eb'}; height: 100%;"></div>
      </div>
    </div>

    <div style="display: flex; gap: .5rem;">
      <button type="button" class="test-btn" data-id="${agent.id}" style="flex: 1;">Test Connection</button>
      <button type="button" class="delete-btn" data-id="${agent.id}" style="flex: 1; background: #fee2e2; color: #991b1b;">Delete</button>
    </div>
  `;

  // Add event listeners
  div.querySelector('.test-btn').addEventListener('click', () => testAgentConnection(agent.id));
  div.querySelector('.delete-btn').addEventListener('click', () => deleteAgent(agent.id));

  return div;
}

async function handleCreateAgent() {
  const formData = new FormData(addAgentForm);
  const type = formData.get('type');
  
  const agentData = {
    name: formData.get('name'),
    type: type,
    model: formData.get('model'),
    apiKey: formData.get('apiKey'),
    tokenBudget: parseInt(formData.get('tokenBudget') || '100000'),
    contextLimit: parseInt(formData.get('contextLimit') || '4096'),
  };

  // Set baseUrl based on type
  if (type === 'nvidia') {
    agentData.baseUrl = 'https://integrate.api.nvidia.com/v1';
  } else if (type === 'openrouter') {
    agentData.baseUrl = 'https://openrouter.ai/api/v1';
  } else if (type === 'custom') {
    agentData.baseUrl = formData.get('baseUrl');
  }

  try {
    const response = await fetch(`${API_BASE}/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(agentData),
    });

    if (!response.ok) {
      throw new Error('Failed to create agent');
    }

    const data = await response.json();
    agents.push(data.agent);
    renderAgents();
    addAgentDialog.close();
  } catch (err) {
    alert(`Error: ${err.message}`);
  }
}

async function testAgentConnection(agentId) {
  try {
    const response = await fetch(`${API_BASE}/agents/${agentId}/test`, {
      method: 'POST',
    });

    if (!response.ok) {
      const data = await response.json();
      showTestDialog(agentId, { error: data.error });
      return;
    }

    const data = await response.json();
    showTestDialog(agentId, data);
  } catch (err) {
    showTestDialog(agentId, { error: err.message });
  }
}

function showTestDialog(agentId, result) {
  const agent = agents.find(a => a.id === agentId);
  
  testResult.innerHTML = result.error 
    ? `<span style="color: #ef4444;">✗ ${escapeHtml(result.error)}</span>`
    : `<span style="color: #22c55e;">✓ Connection successful</span>`;

  if (result.models && result.models.length > 0) {
    modelsList.innerHTML = `
      <h3 style="margin: 0 0 .5rem 0; font-size: .875rem;">Available Models:</h3>
      <ul style="margin: 0; padding-left: 1.5rem; font-size: .75rem; color: var(--color-muted);">
        ${result.models.slice(0, 10).map(m => `<li>${escapeHtml(m)}</li>`).join('')}
        ${result.models.length > 10 ? `<li>... and ${result.models.length - 10} more</li>` : ''}
      </ul>
    `;
  } else if (!result.error) {
    modelsList.innerHTML = '<p style="font-size: .75rem; color: var(--color-muted);">No models found.</p>';
  }

  testConnectionDialog.showModal();
}

async function deleteAgent(agentId) {
  if (!confirm('Are you sure you want to delete this agent? This cannot be undone.')) {
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/agents/${agentId}`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      throw new Error('Failed to delete agent');
    }

    agents = agents.filter(a => a.id !== agentId);
    renderAgents();
  } catch (err) {
    alert(`Error: ${err.message}`);
  }
}

// Utility functions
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

function formatTokens(tokens) {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`;
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(0)}K`;
  }
  return tokens.toString();
}

// Export for testing
export { loadAgents, createAgentCard, formatTokens };