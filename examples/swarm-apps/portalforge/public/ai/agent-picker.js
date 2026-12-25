// US0315: Agent picker component for selecting local or API agents
// Renders a dropdown with agent cards showing type badge, model, budget usage

const API_BASE = '/api/ai';

/**
 * Render an agent picker dropdown.
 * @param {HTMLElement} container - Container element to render into
 * @param {function(Object): void} onSelect - Callback when agent is selected
 */
export function renderAgentPicker(container, onSelect) {
  // Clear container
  container.innerHTML = '';
  
  // Create dropdown wrapper
  const wrapper = document.createElement('div');
  wrapper.className = 'agent-picker';
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.gap = '.5rem';
  
  // Create label
  const label = document.createElement('label');
  label.textContent = 'Select AI Agent';
  label.style.fontWeight = '600';
  label.style.marginBottom = '.25rem';
  wrapper.appendChild(label);
  
  // Create dropdown
  const select = document.createElement('select');
  select.id = 'agent-select';
  select.style.width = '100%';
  select.style.padding = '.5rem';
  select.style.border = '1px solid #d1d5db';
  select.style.borderRadius = '.5rem';
  select.style.fontSize = '1rem';
  wrapper.appendChild(select);
  
  // Create cards container
  const cardsContainer = document.createElement('div');
  cardsContainer.id = 'agent-cards';
  cardsContainer.className = 'agent-cards';
  cardsContainer.style.display = 'none';
  cardsContainer.style.gap = '.5rem';
  cardsContainer.style.flexDirection = 'column';
  wrapper.appendChild(cardsContainer);
  
  container.appendChild(wrapper);
  
  // Fetch available agents and render
  fetchAvailableAgents(select, cardsContainer, onSelect);
  
  // Toggle cards on select focus
  select.addEventListener('focus', () => {
    if (select.options.length > 0) {
      cardsContainer.style.display = 'flex';
    }
  });
  
  // Hide cards on blur (but keep them visible briefly for click)
  select.addEventListener('blur', () => {
    setTimeout(() => {
      cardsContainer.style.display = 'none';
    }, 200);
  });
}

/**
 * Fetch available agents from the API and render them.
 */
async function fetchAvailableAgents(select, cardsContainer, onSelect) {
  try {
    const response = await fetch(`${API_BASE}/agents/available`);
    if (!response.ok) {
      throw new Error(`Failed to fetch agents: ${response.status}`);
    }
    
    const data = await response.json();
    const agents = data.agents || [];
    
    // Populate dropdown
    agents.forEach(agent => {
      const option = document.createElement('option');
      option.value = agent.id;
      option.textContent = agent.name;
      select.appendChild(option);
    });
    
    // Render cards
    agents.forEach(agent => {
      const card = createAgentCard(agent, onSelect);
      cardsContainer.appendChild(card);
    });
    
    // Handle selection
    select.addEventListener('change', () => {
      const selectedAgent = agents.find(a => a.id === select.value);
      if (selectedAgent) {
        // Store in sessionStorage
        sessionStorage.setItem('selectedAgent', JSON.stringify(selectedAgent));
        // Call callback
        onSelect(selectedAgent);
      }
    });
  } catch (err) {
    console.error('Failed to fetch agents:', err);
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Error loading agents';
    option.disabled = true;
    select.appendChild(option);
  }
}

/**
 * Create an agent card element.
 * @param {Object} agent - Agent object
 * @param {function(Object): void} onSelect - Selection callback
 * @returns {HTMLElement}
 */
function createAgentCard(agent, onSelect) {
  const card = document.createElement('div');
  card.className = 'agent-card';
  card.style.border = '1px solid #e5e7eb';
  card.style.borderRadius = '.5rem';
  card.style.padding = '.75rem';
  card.style.cursor = 'pointer';
  card.style.transition = 'border-color .15s, box-shadow .15s';
  card.style.display = 'flex';
  card.style.flexDirection = 'column';
  card.style.gap = '.5rem';
  card.dataset.agentId = agent.id;
  
  // Type badge
  const typeBadge = document.createElement('span');
  typeBadge.textContent = agent.type === 'local' ? 'Local' : 'API';
  typeBadge.style.display = 'inline-block';
  typeBadge.style.padding = '.125rem .375rem';
  typeBadge.style.borderRadius = '.25rem';
  typeBadge.style.fontSize = '.75rem';
  typeBadge.style.fontWeight = '600';
  typeBadge.style.backgroundColor = agent.type === 'local' ? '#e0f2fe' : '#f3f4f6';
  typeBadge.style.color = agent.type === 'local' ? '#0c4a6e' : '#374151';
  
  // Model name
  const modelName = document.createElement('p');
  modelName.textContent = agent.model || 'N/A';
  modelName.style.margin = '0';
  modelName.style.fontWeight = '500';
  
  // Context limit
  const contextInfo = document.createElement('p');
  contextInfo.textContent = `Context: ${agent.contextLimit || 4096}`;
  contextInfo.style.margin = '0';
  contextInfo.style.fontSize = '.875rem';
  contextInfo.style.color = '#6b7280';
  
  // Budget bar
  const budgetBar = createBudgetBar(agent);
  
  // Append elements
  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.appendChild(typeBadge);
  header.appendChild(modelName);
  
  card.appendChild(header);
  card.appendChild(contextInfo);
  card.appendChild(budgetBar);
  
  // Click handler
  card.addEventListener('click', (e) => {
    // Don't trigger if clicking the select element itself
    if (e.target.closest('#agent-select')) return;
    
    // Update select
    const select = document.getElementById('agent-select');
    if (select) {
      select.value = agent.id;
    }
    
    // Store in sessionStorage
    sessionStorage.setItem('selectedAgent', JSON.stringify(agent));
    
    // Call callback
    onSelect(agent);
    
    // Hide cards
    const cardsContainer = document.getElementById('agent-cards');
    if (cardsContainer) {
      cardsContainer.style.display = 'none';
    }
  });
  
  // Hover effect
  card.addEventListener('mouseenter', () => {
    card.style.borderColor = '#93c5fd';
  });
  card.addEventListener('mouseleave', () => {
    card.style.borderColor = '#e5e7eb';
  });
  
  return card;
}

/**
 * Create a budget usage bar.
 * @param {Object} agent - Agent object
 * @returns {HTMLElement}
 */
function createBudgetBar(agent) {
  const container = document.createElement('div');
  container.style.display = 'flex';
  container.style.flexDirection = 'column';
  container.style.gap = '.25rem';
  
  // Only show budget for API agents
  if (agent.type === 'api' && agent.tokenBudget) {
    const usagePercent = agent.tokenBudget > 0
      ? Math.min(100, Math.round((agent.usage || 0) / agent.tokenBudget * 100))
      : 0;
    
    const label = document.createElement('div');
    label.style.display = 'flex';
    label.style.justifyContent = 'space-between';
    label.style.fontSize = '.75rem';
    label.style.color = '#6b7280';
    label.innerHTML = `
      <span>Usage</span>
      <span>${formatTokens(agent.usage || 0)} / ${formatTokens(agent.tokenBudget)}</span>
    `;
    
    const bar = document.createElement('div');
    bar.style.background = '#e5e7eb';
    bar.style.borderRadius = '.5rem';
    bar.style.height = '.5rem';
    bar.style.overflow = 'hidden';
    
    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.width = `${usagePercent}%`;
    fill.style.background = usagePercent > 90 ? '#ef4444' : usagePercent > 75 ? '#f59e0b' : '#2563eb';
    
    bar.appendChild(fill);
    
    container.appendChild(label);
    container.appendChild(bar);
  } else {
    // Local agent - show tokens/s if available
    const label = document.createElement('div');
    label.style.display = 'flex';
    label.style.justifyContent = 'space-between';
    label.style.fontSize = '.75rem';
    label.style.color = '#6b7280';
    label.innerHTML = agent.tokensPerSecond
      ? `<span>Performance</span><span>${agent.tokensPerSecond.toFixed(1)} tokens/s</span>`
      : `<span>Local Server</span>`;
    container.appendChild(label);
  }
  
  return container;
}

/**
 * Format token numbers for display.
 * @param {number} tokens - Token count
 * @returns {string}
 */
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
export { createAgentCard, formatTokens, createBudgetBar };