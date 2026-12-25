// US0316: AI Settings page - Quantization threshold toggle

const API = '/settings/api';

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function byId(id) { return document.getElementById(id); }

function status(message, error = false) {
  const node = byId('quantization-status');
  node.textContent = message;
  node.classList.toggle('is-error', error);
  node.style.color = error ? 'var(--color-danger)' : 'var(--color-success)';
}

async function loadThreshold() {
  try {
    const { threshold } = await request('/ai/threshold');
    byId('quantization-threshold').checked = threshold;
  } catch (error) {
    console.error('Failed to load threshold:', error);
    status('Failed to load setting', true);
  }
}

async function saveThreshold() {
  const threshold = byId('quantization-threshold').checked;
  try {
    await request('/ai/threshold', {
      method: 'POST',
      body: JSON.stringify({ threshold })
    });
    status(threshold ? 'Enabled: showing Q2_K and Q3_K models' : 'Disabled: showing Q4_K_M and above only');
  } catch (error) {
    console.error('Failed to save threshold:', error);
    status('Failed to save setting', true);
    // Revert checkbox
    byId('quantization-threshold').checked = !threshold;
  }
}

export function initAiSettings() {
  loadThreshold();
  
  byId('quantization-threshold').addEventListener('change', saveThreshold);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAiSettings, { once: true });
  } else {
    initAiSettings();
  }
}