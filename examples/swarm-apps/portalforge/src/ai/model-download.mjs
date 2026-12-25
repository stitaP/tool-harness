// US0312: Resumable model download with progress, verification, and cancel
// Downloads GGUF files from HuggingFace Hub with SSE progress updates
// NO REUSE: GridSight workbook-toolbar (US0092) and load-table (US00112) are for workbook sharing and query loading, not model downloads

import { createHash } from 'node:crypto';
import { writeFile, rename, unlink, mkdir, stat, open } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createTable, insert, deleteModel, list } from '../db/ai-models.mjs';
import { getDb } from '../db/database.mjs';

// Default models directory
const DEFAULT_MODELS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../models'
);

// Progress event interval (5 MB or 2 seconds, whichever comes first)
const PROGRESS_INTERVAL_MS = 2000;
const PROGRESS_INTERVAL_BYTES = 5 * 1024 * 1024;

/**
 * Sanitize a filename for safe filesystem use.
 * @param {string} filename
 * @returns {string}
 */
function sanitizeFilename(filename) {
  // Remove any path components and keep only the base name
  let safe = basename(filename);
  // Replace potentially dangerous characters
  safe = safe.replace(/[^a-zA-Z0-9._-]/g, '_');
  return safe;
}

/**
 * Download a model file from HuggingFace with resume support.
 * 
 * @param {Object} options
 * @param {string} options.repo - HuggingFace repo (e.g., "TheBloke/Llama-2-7B-Chat-GGUF")
 * @param {string} options.filename - GGUF filename (e.g., "llama-2-7b-chat.Q4_K_M.gguf")
 * @param {string} [options.quantization] - Quantization level
 * @param {string} [options.modelsDir] - Local models directory (default: ./models/)
 * @param {string} [options.hfToken] - HuggingFace API token for private repos
 * @param {string} [options.downloadUrl] - Override download URL (for testing)
 * @param {Function} [onProgress] - Progress callback (bytesReceived, totalBytes) => void
 * @returns {Promise<Object>} - { id, repo, filename, path, size, quantization, sha256, downloadedAt }
 */
export async function downloadModel(options, onProgress) {
  const {
    repo,
    filename,
    quantization,
    modelsDir = DEFAULT_MODELS_DIR,
    hfToken,
    downloadUrl,
    onProgress: progressCallback,
  } = options;

  if (!repo || !filename) {
    throw new Error('repo and filename are required');
  }

  // Ensure models directory exists
  await mkdir(modelsDir, { recursive: true });

  const safeFilename = sanitizeFilename(filename);
  const partPath = resolve(modelsDir, `${safeFilename}.part`);
  const finalPath = resolve(modelsDir, safeFilename);

  // Build download URL (use override if provided, otherwise build HuggingFace URL)
  const url = downloadUrl || `https://huggingface.co/${encodeURIComponent(repo)}/resolve/main/${encodeURIComponent(filename)}`;

  // Check if partial download exists for resume
  let existingBytes = 0;
  let existingHash = createHash('sha256');
  try {
    const stats = await stat(partPath);
    existingBytes = stats.size;
    // We'll compute hash incrementally during download
  } catch {
    // File doesn't exist, start fresh
    existingBytes = 0;
  }

  // Setup headers for resume
  const headers = {};
  if (existingBytes > 0) {
    headers['Range'] = `bytes=${existingBytes}-`;
  }
  if (hfToken) {
    headers['Authorization'] = `Bearer ${hfToken}`;
  }

  // Start hash computation with existing bytes if resuming
  if (existingBytes > 0) {
    const { promises: fs } = await import('node:fs');
    const existingContent = await fs.readFile(partPath);
    existingHash.update(existingContent);
  }

  // Generate model ID
  const modelId = `model-${randomUUID().slice(0, 8)}`;

  // Track last progress update time
  let lastProgressTime = Date.now();
  let lastProgressBytes = existingBytes;

  // Fetch with abort signal support
  const controller = new AbortController();
  const response = await fetch(url, { headers, signal: controller.signal });

  if (!response.ok) {
    if (response.status === 416) {
      // Range not satisfiable - file might be complete, try fresh download
      await unlink(partPath).catch(() => {});
      return downloadModel({ ...options, modelsDir, hfToken, onProgress: progressCallback }, progressCallback);
    }
    throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  }

  // Get total size from headers
  // For fresh downloads: Content-Length gives the full file size
  // For resumed downloads: Content-Range gives the full file size in the last field
  let totalBytes = null;
  if (response.headers.has('content-range')) {
    const contentRange = response.headers.get('content-range');
    const match = contentRange.match(/bytes (\d+)-(\d+)\/(\d+)/);
    if (match) {
      // fullSize is the total file size
      totalBytes = parseInt(match[3], 10);
    }
  } else {
    const contentLength = response.headers.get('content-length');
    totalBytes = contentLength ? parseInt(contentLength, 10) : null;
  }

  // Stream the response and write to file
  const fileHandle = await open(partPath, 'a');
  
  try {
    const reader = response.body.getReader();
    let receivedBytes = existingBytes;

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      // Write chunk to file
      await fileHandle.write(value, 0, value.length, receivedBytes);
      receivedBytes += value.length;

      // Update hash
      existingHash.update(value);

      // Check for progress update (every 5MB or 2 seconds)
      const now = Date.now();
      const timeSinceLastProgress = now - lastProgressTime;
      const bytesSinceLastProgress = receivedBytes - lastProgressBytes;

      if (bytesSinceLastProgress >= PROGRESS_INTERVAL_BYTES || timeSinceLastProgress >= PROGRESS_INTERVAL_MS) {
        if (progressCallback && totalBytes) {
          progressCallback(receivedBytes, totalBytes);
        }
        lastProgressTime = now;
        lastProgressBytes = receivedBytes;
      }

      // Check if aborted
      if (controller.signal.aborted) {
        throw new Error('Download cancelled');
      }
    }

    // Final progress update
    if (progressCallback && totalBytes) {
      progressCallback(receivedBytes, totalBytes);
    }

    // Close file handle
    await fileHandle.close();

    // Verify file size
    const finalStats = await stat(partPath);
    const finalSize = finalStats.size;

    // Size verification: if we know the expected size, verify it matches
    if (totalBytes !== null && finalSize !== totalBytes) {
      // Size mismatch - delete partial file
      await unlink(partPath);
      throw new Error(`Size mismatch: expected ${totalBytes}, got ${finalSize}`);
    }

    // Compute final hash
    const finalHash = existingHash.digest('hex');

    // Rename .part to final name
    await rename(partPath, finalPath);

    // Record in database
    const db = getDb();
    createTable(db);

    const modelRecord = {
      id: modelId,
      repo,
      filename: safeFilename,
      path: finalPath,
      size: finalSize,
      quantization,
      sha256: finalHash,
    };

    const result = insert(db, modelRecord);

    return result;
  } catch (err) {
    // Clean up partial file on error
    try {
      await fileHandle.close();
    } catch {
      // Already closed or never opened
    }
    await unlink(partPath).catch(() => {});
    throw err;
  }
}

/**
 * Cancel a download by deleting the .part file.
 * @param {string} partPath - Path to the .part file
 */
export async function cancelDownload(partPath) {
  try {
    await unlink(partPath);
  } catch {
    // File might not exist
  }
}

/**
 * Delete a downloaded model (file and database record).
 * @param {string} modelId - Model ID
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance
 * @returns {Promise<boolean>} - True if deleted
 */
export async function deleteModelById(modelId, db = getDb()) {
  // Get model record first
  const model = list(db).find(m => m.id === modelId);
  if (!model) {
    return false;
  }

  // Delete file
  try {
    await unlink(model.path);
  } catch {
    // File might not exist
  }

  // Delete from database
  return deleteModel(db, modelId);
}

/**
 * List all downloaded models.
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Promise<Array>}
 */
export async function listDownloadedModels(db = getDb()) {
  createTable(db);
  return list(db);
}

export default {
  downloadModel,
  cancelDownload,
  deleteModelById,
  listDownloadedModels,
  DEFAULT_MODELS_DIR,
};