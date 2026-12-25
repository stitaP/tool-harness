// US0316 + US0313: Local models management (delete) and local llama.cpp server lifecycle UI

const API = '/api/ai/models';

// Format bytes to human readable string
function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Format date
function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

// Format uptime in human readable format
function formatUptime(seconds) {
  if (seconds < 60) {
    return `${Math.floor(seconds)}s`;
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

// Fetch downloaded models
async function fetchModels() {
  const response = await fetch('/api/ai/models/list');
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }
  const data = await response.json();
  return data.models || [];
}

// Start the local server
async function startServer(modelId, contextSize, threads) {
  const response = await fetch('/api/ai/local/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId, contextSize, threads }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to start server');
  }

  return response.json();
}

// Stop the local server
async function stopServer() {
  const response = await fetch('/api/ai/local/stop', {
    method: 'POST',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to stop server');
  }

  return response.json();
}

// Get server status
async function getServerStatus() {
  const response = await fetch('/api/ai/local/status');
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }
  return response.json();
}

// Delete a model (US0316): DELETE /api/ai/models/:id
async function deleteModel(modelId) {
  const response = await fetch(`${API}/${encodeURIComponent(modelId)}`, {
    method: 'DELETE'
  });
  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || `HTTP ${response.status}: ${response.statusText}`);
  }
  return response.json();
}

// Render models table (US0316)
function renderModels(models) {
  const tbody = document.getElementById('models-tbody');
  const emptyState = document.getElementById('empty-state');
  const info = document.getElementById('models-info');

  tbody.innerHTML = '';

  if (models.length === 0) {
    emptyState.style.display = 'block';
    info.textContent = 'No downloaded models.';
    return;
  }

  emptyState.style.display = 'none';
  info.textContent = `${models.length} model(s) downloaded.`;

  models.forEach(model => {
    const tr = document.createElement('tr');

    // Filename
    const tdFilename = document.createElement('td');
    tdFilename.textContent = model.filename;
    tr.appendChild(tdFilename);

    // Repo
    const tdRepo = document.createElement('td');
    tdRepo.textContent = model.repo;
    tdRepo.style.fontSize = '.875rem';
    tdRepo.style.color = 'var(--color-muted)';
    tr.appendChild(tdRepo);

    // Size
    const tdSize = document.createElement('td');
    tdSize.textContent = formatSize(model.size);
    tdSize.className = 'size-cell';
    tr.appendChild(tdSize);

    // Quantization
    const tdQuant = document.createElement('td');
    tdQuant.textContent = model.quantization || 'Unknown';
    tr.appendChild(tdQuant);

    // Downloaded
    const tdDate = document.createElement('td');
    tdDate.textContent = formatDate(model.downloadedAt);
    tdDate.className = 'date-cell';
    tr.appendChild(tdDate);

    // Action - Delete button
    const tdAction = document.createElement('td');
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'Delete';
    deleteBtn.className = 'delete-btn';
    deleteBtn.setAttribute('data-model-id', model.id);
    deleteBtn.setAttribute('data-model-filename', model.filename);
    deleteBtn.addEventListener('click', () => openDeleteModal(model));
    tdAction.appendChild(deleteBtn);
    tr.appendChild(tdAction);

    tbody.appendChild(tr);
  });
}

// Delete modal handling (US0316)
let modelToDelete = null;

function openDeleteModal(model) {
  modelToDelete = model;
  const modal = document.getElementById('delete-modal');
  const message = document.getElementById('delete-modal-message');
  const details = document.getElementById('delete-modal-details');

  message.textContent = `Are you sure you want to delete "${model.filename}"?`;
  details.textContent = `Repo: ${model.repo}\nSize: ${formatSize(model.size)}\nQuantization: ${model.quantization || 'Unknown'}\nDownloaded: ${formatDate(model.downloadedAt)}`;

  modal.showModal();
}

function closeDeleteModal() {
  const modal = document.getElementById('delete-modal');
  modal.close();
  modelToDelete = null;
}

async function confirmDelete() {
  if (!modelToDelete) return;

  const confirmBtn = document.getElementById('delete-confirm');
  const cancelBtn = document.getElementById('delete-cancel');

  // Disable buttons during deletion
  confirmBtn.disabled = true;
  cancelBtn.disabled = true;
  confirmBtn.textContent = 'Deleting...';

  try {
    await deleteModel(modelToDelete.id);
    closeDeleteModal();
    await loadModels(); // Refresh the list
  } catch (err) {
    console.error('Error deleting model:', err);
    alert('Failed to delete model: ' + err.message);
  } finally {
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
    confirmBtn.textContent = 'Delete';
  }
}

// Load and render models (US0316)
async function loadModels() {
  try {
    const models = await fetchModels();
    renderModels(models);
    return models;
  } catch (err) {
    console.error('Error loading models:', err);
    document.getElementById('models-info').textContent = 'Error loading models: ' + err.message;
    document.getElementById('models-info').style.color = 'var(--color-danger)';
    return [];
  }
}

// Update the status card UI (US0313)
function updateStatusCard(status) {
  const statusCard = document.getElementById('status-card');
  const errorSection = document.getElementById('error-section');

  if (status.running) {
    statusCard.style.display = 'block';
    errorSection.style.display = 'none';

    document.getElementById('status-pid').textContent = status.pid || '-';
    document.getElementById('status-port').textContent = status.port || '-';
    document.getElementById('status-uptime').textContent = formatUptime(status.uptime);
    document.getElementById('status-health').textContent = status.health || '-';
    document.getElementById('status-tps').textContent = status.tokensPerSecond ? status.tokensPerSecond.toFixed(2) : '-';
  } else {
    statusCard.style.display = 'none';
  }
}

// Show error message
function showError(message) {
  const errorSection = document.getElementById('error-section');
  document.getElementById('error-message').textContent = message;
  errorSection.style.display = 'block';
}

// Clear error message
function clearError() {
  const errorSection = document.getElementById('error-section');
  errorSection.style.display = 'none';
}

// Poll server status
let pollInterval = null;

function startPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
  }
  pollInterval = setInterval(async () => {
    try {
      const status = await getServerStatus();
      updateStatusCard(status);

      // Stop polling if server is no longer running
      if (!status.running) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    } catch (err) {
      console.error('Error polling status:', err);
    }
  }, 5000);
}

function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

// Main initialization (US0316 models list + US0313 server control)
document.addEventListener('DOMContentLoaded', async () => {
  const modelSelect = document.getElementById('model-select');
  const contextSizeInput = document.getElementById('context-size');
  const threadCountInput = document.getElementById('thread-count');
  const startBtn = document.getElementById('start-btn');
  const stopBtn = document.getElementById('stop-btn');

  // Load models: render table (US0316) and populate selector (US0313)
  const models = await loadModels();
  models.forEach(model => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.filename || model.name;
    modelSelect.appendChild(option);
  });

  // Modal event listeners (US0316)
  document.getElementById('delete-cancel').addEventListener('click', closeDeleteModal);
  document.getElementById('delete-confirm').addEventListener('click', confirmDelete);

  // Close modal on backdrop click
  document.getElementById('delete-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      closeDeleteModal();
    }
  });

  // Close modal on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDeleteModal();
    }
  });

  // Start button handler
  startBtn.addEventListener('click', async () => {
    const modelId = modelSelect.value;
    const contextSize = parseInt(contextSizeInput.value, 10);
    const threads = parseInt(threadCountInput.value, 10);

    if (!modelId) {
      showError('Please select a model');
      return;
    }

    clearError();
    startBtn.disabled = true;
    startBtn.textContent = 'Starting...';

    try {
      await startServer(modelId, contextSize, threads);
      startPolling();
      // Refresh status after a short delay
      setTimeout(async () => {
        const status = await getServerStatus();
        updateStatusCard(status);
        startBtn.disabled = false;
        startBtn.textContent = 'Start Server';
      }, 1000);
    } catch (err) {
      showError(err.message);
      startBtn.disabled = false;
      startBtn.textContent = 'Start Server';
    }
  });

  // Stop button handler
  stopBtn.addEventListener('click', async () => {
    clearError();
    stopBtn.disabled = true;
    stopBtn.textContent = 'Stopping...';

    try {
      await stopServer();
      stopPolling();
      document.getElementById('status-card').style.display = 'none';
    } catch (err) {
      showError(err.message);
    } finally {
      stopBtn.disabled = false;
      stopBtn.textContent = 'Stop Server';
    }
  });

  // Initial status check
  try {
    const status = await getServerStatus();
    if (status.running) {
      updateStatusCard(status);
      startPolling();
    }
  } catch (err) {
    console.error('Error checking initial status:', err);
  }
});
