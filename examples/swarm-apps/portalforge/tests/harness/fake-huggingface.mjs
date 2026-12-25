// US0331: Fake Hugging Face Hub adapter for deterministic tests.
// Implements the same interface as the real counterparts:
//   - search:   src/ai/hf-search.mjs  -> searchModels(query, options)
//   - download: src/ai/model-download.mjs -> downloadModel(options, onProgress)
// Search returns models with size/quantization/RAM; download emits progress
// events and verifies the sha256 hash of the payload.

import { createHash, randomUUID } from 'node:crypto';

/** Default fake model catalog returned by searchModels(). */
const DEFAULT_MODELS = [
  {
    repo: 'fake-org/Tiny-Llama-1B-GGUF',
    filename: 'tiny-llama-1b.Q4_K_M.gguf',
    size: 600 * 1024 * 1024,
    quantization: 'Q4_K_M',
  },
  {
    repo: 'fake-org/Tiny-Llama-1B-GGUF',
    filename: 'tiny-llama-1b.Q8_0.gguf',
    size: 1100 * 1024 * 1024,
    quantization: 'Q8_0',
  },
  {
    repo: 'fake-org/Mini-Mistral-3B-GGUF',
    filename: 'mini-mistral-3b.Q2_K.gguf',
    size: 1800 * 1024 * 1024,
    quantization: 'Q2_K',
  },
];

// RAM multiplier used by the real search (size * 1.2 for context + overhead).
const RAM_FACTOR = 1.2;

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

/**
 * Create a fake Hugging Face adapter with configurable responses.
 *
 * @param {object} [config]
 * @param {Array}  [config.models] - model entries {repo, filename, size, quantization}
 * @param {number} [config.freeRam] - fake free RAM in bytes (default 8 GiB)
 * @param {number} [config.chunkSize] - download chunk size in bytes (default 64 KiB)
 * @param {number} [config.delayMs] - artificial per-chunk delay (default 0)
 */
export function createFakeHuggingFace(config = {}) {
  const models = config.models ?? DEFAULT_MODELS;
  const freeRam = config.freeRam ?? 8 * 1024 * 1024 * 1024;
  const chunkSize = config.chunkSize ?? 64 * 1024;
  const delayMs = config.delayMs ?? 0;

  /**
   * Fake of searchModels(query, options) from src/ai/hf-search.mjs.
   * Returns {results, total, page, limit, freeRam, freeRamHuman}; each result
   * carries size, sizeHuman, quantization, ramNeeded, ramNeededHuman,
   * fitsInRam.
   */
  async function searchModels(query = '', options = {}) {
    const page = options.page || 1;
    const limit = options.limit || 20;
    const q = String(query).toLowerCase();

    const all = models
      .filter((m) => !q || m.repo.toLowerCase().includes(q) || m.filename.toLowerCase().includes(q))
      .map((m) => {
        const ramNeeded = Math.ceil(m.size * RAM_FACTOR);
        return {
          repo: m.repo,
          filename: m.filename,
          size: m.size,
          sizeHuman: formatBytes(m.size),
          quantization: m.quantization,
          ramNeeded,
          ramNeededHuman: formatBytes(ramNeeded),
          fitsInRam: ramNeeded <= freeRam,
        };
      });

    all.sort((a, b) => a.size - b.size);
    const total = all.length;
    const start = (page - 1) * limit;
    return {
      results: all.slice(start, start + limit),
      total,
      page,
      limit,
      freeRam,
      freeRamHuman: formatBytes(freeRam),
    };
  }

  /**
   * Fake of downloadModel(options, onProgress) from src/ai/model-download.mjs.
   * Streams a deterministic payload in chunks, emits onProgress(received,
   * total) events, and verifies the sha256 of the downloaded bytes against
   * options.expectedSha256 when provided.
   *
   * @param {object} options - {repo, filename, expectedSha256?, size?}
   * @param {(received:number, total:number)=>void} [onProgress]
   * @returns {Promise<{id:string, repo:string, filename:string, size:number, quantization:string, sha256:string, downloadedAt:string}>}
   */
  async function downloadModel(options, onProgress) {
    const { repo, filename } = options ?? {};
    if (!repo || !filename) throw new Error('repo and filename are required');

    const catalogEntry = models.find((m) => m.repo === repo && m.filename === filename);
    const totalBytes = options.size ?? catalogEntry?.size ?? 1024 * 1024;

    // Deterministic payload derived from repo+filename so the hash is stable.
    const seed = createHash('sha256').update(`${repo}/${filename}`).digest();
    const hash = createHash('sha256');
    let received = 0;
    const events = [];
    while (received < totalBytes) {
      const n = Math.min(chunkSize, totalBytes - received);
      // Repeat the seed bytes to fill the chunk.
      const chunk = Buffer.alloc(n);
      for (let i = 0; i < n; i++) chunk[i] = seed[i % seed.length];
      hash.update(chunk);
      received += n;
      events.push([received, totalBytes]);
      if (onProgress) onProgress(received, totalBytes);
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }

    const sha256 = hash.digest('hex');
    if (options.expectedSha256 && options.expectedSha256 !== sha256) {
      throw new Error(`sha256 mismatch: expected ${options.expectedSha256}, got ${sha256}`);
    }

    const quantMatch = filename.match(/(Q[234568]_K(?:_[A-Z])?)/);
    return {
      id: `model-${randomUUID().slice(0, 8)}`,
      repo,
      filename,
      size: received,
      quantization: quantMatch ? quantMatch[1] : options.quantization ?? null,
      sha256,
      downloadedAt: new Date().toISOString(),
      progressEvents: events,
    };
  }

  /**
   * Compute the sha256 the fake download will produce for a repo/filename, so
   * tests can pass expectedSha256 and exercise hash verification.
   */
  function expectedHashFor(repo, filename, size = 1024 * 1024) {
    const seed = createHash('sha256').update(`${repo}/${filename}`).digest();
    const hash = createHash('sha256');
    let received = 0;
    while (received < size) {
      const n = Math.min(chunkSize, size - received);
      const chunk = Buffer.alloc(n);
      for (let i = 0; i < n; i++) chunk[i] = seed[i % seed.length];
      hash.update(chunk);
      received += n;
    }
    return hash.digest('hex');
  }

  return {
    name: 'huggingface',
    searchModels,
    downloadModel,
    expectedHashFor,
    listDownloadedModels: async () => [],
  };
}

export default { createFakeHuggingFace, DEFAULT_MODELS };
