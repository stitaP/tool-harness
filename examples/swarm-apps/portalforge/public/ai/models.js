// US0311: Hugging Face model search with RAM-aware listing
// US0316: Modified to use quantization threshold from settings

// Quantization levels ordered from lowest to highest
const QUANTIZATION_LEVELS = ['Q2_K', 'Q3_K', 'Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0'];

// Format bytes to human readable string
function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Format RAM in GB
function formatRAM(bytes) {
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

// Get quantization level index
function getQuantizationIndex(level) {
  return QUANTIZATION_LEVELS.indexOf(level);
}

// Fetch quantization threshold from settings
async function fetchQuantizationThreshold() {
  try {
    const response = await fetch('/settings/api/ai/threshold');
    if (response.ok) {
      const data = await response.json();
      return data.threshold ? 'Q2_K' : 'Q4_K_M';
    }
  } catch (err) {
    console.warn('Failed to fetch quantization threshold, using default:', err);
  }
  return 'Q4_K_M'; // Default
}

// Fetch and render models
async function searchModels(query = '', quantizationFilter = 'Q4_K_M', page = 1, limit = 20) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  params.set('page', page);
  params.set('limit', limit);
  params.set('quantization', quantizationFilter);
  
  const response = await fetch(`/api/ai/models/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }
  return response.json();
}

// Render models table
function renderModels(models, freeRam) {
  const tbody = document.getElementById('models-tbody');
  tbody.innerHTML = '';
  
  if (models.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 2rem;">No models found matching your criteria.</td></tr>';
    return;
  }
  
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
    tr.appendChild(tdSize);
    
    // Quantization
    const tdQuant = document.createElement('td');
    tdQuant.textContent = model.quantization;
    tr.appendChild(tdQuant);
    
    // RAM Needed
    const tdRam = document.createElement('td');
    tdRam.textContent = formatRAM(model.ramNeeded);
    tr.appendChild(tdRam);
    
    // Fits in RAM
    const tdFits = document.createElement('td');
    const badge = document.createElement('span');
    badge.textContent = model.fitsInRam ? 'Yes' : 'No';
    badge.style.padding = '.25rem .5rem';
    badge.style.borderRadius = 'var(--radius)';
    badge.style.fontSize = '.875rem';
    badge.style.fontWeight = '500';
    badge.style.backgroundColor = model.fitsInRam ? 'var(--color-success-bg)' : 'var(--color-danger-bg)';
    badge.style.color = model.fitsInRam ? 'var(--color-success)' : 'var(--color-danger)';
    tdFits.appendChild(badge);
    tr.appendChild(tdFits);
    
    // Action
    const tdAction = document.createElement('td');
    const downloadBtn = document.createElement('button');
    downloadBtn.textContent = 'Download';
    downloadBtn.className = 'suite-link';
    downloadBtn.style.backgroundColor = model.fitsInRam ? 'var(--color-primary)' : 'var(--color-border)';
    downloadBtn.style.color = 'white';
    downloadBtn.style.cursor = model.fitsInRam ? 'pointer' : 'not-allowed';
    downloadBtn.disabled = !model.fitsInRam;
    downloadBtn.addEventListener('click', () => {
      if (model.fitsInRam) {
        alert(`Download: ${model.filename} from ${model.repo}`);
      }
    });
    tdAction.appendChild(downloadBtn);
    tr.appendChild(tdAction);
    
    tbody.appendChild(tr);
  });
}

// Update free RAM display
function updateRamDisplay(freeRam) {
  const el = document.getElementById('free-ram-display');
  el.textContent = formatRAM(freeRam) + ' free';
}

// Update pagination controls
function updatePagination(page, totalPages, totalItems) {
  const prevBtn = document.getElementById('prev-page');
  const nextBtn = document.getElementById('next-page');
  const pageInfo = document.getElementById('page-info');
  
  prevBtn.disabled = page <= 1;
  nextBtn.disabled = page >= totalPages;
  pageInfo.textContent = `Page ${page} of ${totalPages} (${totalItems} total models)`;
}

// Main initialization
document.addEventListener('DOMContentLoaded', async () => {
  let currentPage = 1;
  let currentQuery = '';
  let currentQuant = 'Q4_K_M';
  
  const searchForm = document.getElementById('search-form');
  const quantSelect = document.getElementById('quantization-filter');
  const prevBtn = document.getElementById('prev-page');
  const nextBtn = document.getElementById('next-page');
  
  // Fetch quantization threshold from settings
  currentQuant = await fetchQuantizationThreshold();
  
  // Set the select to match the threshold
  quantSelect.value = currentQuant;
  
  // Load initial data
  await loadPage(1, '', currentQuant);
  
  // Search form submit
  searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = document.getElementById('search-query').value.trim();
    const quant = document.getElementById('quantization-filter').value;
    currentPage = 1;
    currentQuery = query;
    currentQuant = quant;
    await loadPage(currentPage, currentQuery, currentQuant);
  });
  
  // Quantization filter change
  quantSelect.addEventListener('change', () => {
    currentQuant = quantSelect.value;
    currentPage = 1;
    loadPage(currentPage, currentQuery, currentQuant);
  });
  
  // Pagination
  prevBtn.addEventListener('click', async () => {
    if (currentPage > 1) {
      currentPage--;
      await loadPage(currentPage, currentQuery, currentQuant);
    }
  });
  
  nextBtn.addEventListener('click', async () => {
    currentPage++;
    await loadPage(currentPage, currentQuery, currentQuant);
  });
  
  async function loadPage(page, query, quant) {
    try {
      const data = await searchModels(query, quant, page);
      renderModels(data.models, data.freeRam);
      updateRamDisplay(data.freeRam);
      updatePagination(data.page, data.totalPages, data.total);
    } catch (err) {
      console.error('Error loading models:', err);
      document.getElementById('results-info').textContent = 'Error loading models: ' + err.message;
    }
  }
});