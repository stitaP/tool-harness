// US0311: Hugging Face model search with RAM-aware listing
// Searches Hugging Face Hub API for GGUF text-generation models
// and filters by quantization with RAM requirement estimation.
// NO REUSE: module:gridsight/src/io/print.ts is for PDF-ready HTML print views with Excel-like sheet formatting; this card requires a Hugging Face model search UI with search input, quantization filters, and results table - fundamentally different use case.

import { freemem } from 'node:os';

// Quantization levels ordered from smallest to largest
// Q4_K_S is treated as equivalent to Q4_K_M for filtering purposes
const QUANTIZATION_LEVELS = ['Q2_K', 'Q3_K', 'Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0'];

// Default quantization threshold
const DEFAULT_QUANTIZATION_THRESHOLD = 'Q4_K_M';

/**
 * Normalize quantization level to standard form.
 * Q3_K_S, Q4_K_S, Q5_K_S are treated as their base forms (Q3_K, Q4_K_M, Q5_K_M)
 * @param {string} level - The quantization level
 * @returns {string} The normalized level
 */
function normalizeQuantization(level) {
  if (level === 'Q3_K_S') return 'Q3_K';
  if (level === 'Q4_K_S') return 'Q4_K_M';
  if (level === 'Q5_K_S') return 'Q5_K_M';
  return level;
}

/**
 * Parse quantization level from filename.
 * Matches patterns like: model-Q4_K_M.gguf, model-Q5_K_S.gguf, model-Q2_K.gguf
 * @param {string} filename - The GGUF filename
 * @returns {string|null} The quantization level or null if not found
 */
function parseQuantization(filename) {
  // Match Q2_K, Q3_K, Q4_K_M, Q4_K_S, Q5_K_M, Q5_K_S, Q6_K, Q8_0
  const match = filename.match(/(Q[234568]_K(?:_[A-Z])?)/);
  if (!match) return null;
  return normalizeQuantization(match[1]);
}

/**
 * Convert bytes to human-readable string.
 * @param {number} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/**
 * Get the index of a quantization level in the ordered list.
 * @param {string} level
 * @returns {number}
 */
function quantizationIndex(level) {
  const idx = QUANTIZATION_LEVELS.indexOf(level);
  return idx === -1 ? Infinity : idx;
}

/**
 * Search Hugging Face Hub for GGUF text-generation models.
 * @param {string} query - Search query
 * @param {Object} options - Search options
 * @param {number} options.page - Page number (1-based)
 * @param {number} options.limit - Results per page
 * @param {string} options.quantizationFilter - Minimum quantization level to show
 * @param {string} [options.hfToken] - Hugging Face API token (optional)
 * @returns {Promise<Object>} - {results: [], total: number, page: number, limit: number, freeRam: number}
 */
export async function searchModels(query, options = {}) {
  const page = options.page || 1;
  const limit = options.limit || 20;
  const quantizationFilter = options.quantizationFilter || DEFAULT_QUANTIZATION_THRESHOLD;
  const hfToken = options.hfToken || process.env.HF_TOKEN;

  // Get free RAM
  const freeRam = freemem();

  // Build API URL
  const apiUrl = new URL('https://huggingface.co/api/models');
  apiUrl.searchParams.set('filter', 'text-generation');
  apiUrl.searchParams.set('search', query);
  apiUrl.searchParams.set('limit', limit * 3); // Fetch extra to filter by quantization
  apiUrl.searchParams.set('sort', 'downloads'); // Sort by popularity
  apiUrl.searchParams.set('direction', 'desc');

  // Make request
  const headers = {};
  if (hfToken) {
    headers['Authorization'] = `Bearer ${hfToken}`;
  }

  const response = await fetch(apiUrl.toString(), { headers });
  if (!response.ok) {
    throw new Error(`HuggingFace API error: ${response.status} ${response.statusText}`);
  }

  const models = await response.json();

  // Process each model to find GGUF files
  const allResults = [];

  for (const model of models) {
    const modelId = model.modelId || model.id;
    if (!modelId) continue;

    try {
      // Fetch siblings (files) for this model
      const siblingsUrl = `https://huggingface.co/api/models/${encodeURIComponent(modelId)}/tree`;
      const siblingsResponse = await fetch(siblingsUrl, { headers });

      if (!siblingsResponse.ok) continue;

      const siblings = await siblingsResponse.json();

      // Find GGUF files
      for (const sibling of siblings) {
        const filename = sibling.rfilename || sibling.path || sibling.name;
        if (!filename || !filename.toLowerCase().endsWith('.gguf')) continue;

        // Parse quantization from filename
        const quantization = parseQuantization(filename);
        if (!quantization) continue;

        // Check quantization filter
        if (quantizationIndex(quantization) < quantizationIndex(quantizationFilter)) continue;

        // Get file size
        const size = sibling.size || sibling.bytes || 0;

        // Calculate RAM needed (model size * 1.2 for context + overhead)
        const ramNeeded = Math.ceil(size * 1.2);

        allResults.push({
          repo: modelId,
          filename,
          size,
          sizeHuman: formatBytes(size),
          quantization,
          ramNeeded,
          ramNeededHuman: formatBytes(ramNeeded),
          fitsInRam: ramNeeded <= freeRam,
        });
      }
    } catch (err) {
      // Skip models that fail to load siblings
      continue;
    }
  }

  // Sort by size (ascending by default, or descending if sort=size)
  const sortBy = options.sort || 'size';
  const sortDir = options.direction || 'asc';
  allResults.sort((a, b) => {
    const valA = sortBy === 'size' ? a.size : a.ramNeeded;
    const valB = sortBy === 'size' ? b.size : b.ramNeeded;
    return sortDir === 'desc' ? b[valB] - a[valA] : a[valA] - b[valB];
  });

  // Apply pagination
  const total = allResults.length;
  const startIdx = (page - 1) * limit;
  const paginatedResults = allResults.slice(startIdx, startIdx + limit);

  return {
    results: paginatedResults,
    total,
    page,
    limit,
    freeRam,
    freeRamHuman: formatBytes(freeRam),
  };
}

/**
 * Get available quantization levels.
 * @returns {string[]}
 */
export function getQuantizationLevels() {
  return [...QUANTIZATION_LEVELS];
}

// Named exports for constants
export { QUANTIZATION_LEVELS, DEFAULT_QUANTIZATION_THRESHOLD };

export default {
  searchModels,
  getQuantizationLevels,
  QUANTIZATION_LEVELS,
  DEFAULT_QUANTIZATION_THRESHOLD,
};