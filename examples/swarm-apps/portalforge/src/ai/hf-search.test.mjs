// US0311: Tests for Hugging Face model search with RAM-aware listing
// Uses a mock fetch to simulate HuggingFace API responses

import { test, describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { searchModels, getQuantizationLevels, QUANTIZATION_LEVELS, DEFAULT_QUANTIZATION_THRESHOLD } from './hf-search.mjs';

// Mock fetch implementation
let mockFetch = null;
let originalFetch = globalThis.fetch;

// Sample mock data for HuggingFace API
const mockModels = [
  { id: 'TheBloke/Llama-2-7B-Chat-GGUF' },
  { id: 'TheBloke/Mistral-7B-Instruct-v0.2-GGUF' },
  { id: 'TheBloke/Nous-Hermes-Llama-2-7B-GGUF' },
];

const mockSiblings = {
  'TheBloke/Llama-2-7B-Chat-GGUF': [
    { name: 'llama-2-7b-chat.Q4_K_M.gguf', size: 4000000000, rfilename: 'llama-2-7b-chat.Q4_K_M.gguf' },
    { name: 'llama-2-7b-chat.Q5_K_M.gguf', size: 5000000000, rfilename: 'llama-2-7b-chat.Q5_K_M.gguf' },
    { name: 'llama-2-7b-chat.Q8_0.gguf', size: 7000000000, rfilename: 'llama-2-7b-chat.Q8_0.gguf' },
  ],
  'TheBloke/Mistral-7B-Instruct-v0.2-GGUF': [
    { name: 'mistral-7b-v0.2.Q4_K_M.gguf', size: 4500000000, rfilename: 'mistral-7b-v0.2.Q4_K_M.gguf' },
    { name: 'mistral-7b-v0.2.Q3_K_S.gguf', size: 3500000000, rfilename: 'mistral-7b-v0.2.Q3_K_S.gguf' },
  ],
  'TheBloke/Nous-Hermes-Llama-2-7B-GGUF': [
    { name: 'nous-hermes-llama-2-7b.Q4_K_M.gguf', size: 4200000000, rfilename: 'nous-hermes-llama-2-7b.Q4_K_M.gguf' },
    { name: 'nous-hermes-llama-2-7b.Q2_K.gguf', size: 2800000000, rfilename: 'nous-hermes-llama-2-7b.Q2_K.gguf' },
  ],
};

function setupMockFetch() {
  globalThis.fetch = (url, options) => {
    const urlStr = url.toString();
    
    // Mock models list endpoint
    if (urlStr.startsWith('https://huggingface.co/api/models') && !urlStr.includes('/tree')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockModels),
      });
    }
    
    // Mock siblings/tree endpoint - handle URL-encoded model IDs
    if (urlStr.includes('/tree')) {
      // Decode the URL to get the model ID
      const decodedUrl = decodeURIComponent(urlStr);
      const match = decodedUrl.match(/api\/models\/(.+)\/tree/);
      if (match) {
        const modelId = match[1];
        const siblings = mockSiblings[modelId] || [];
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(siblings),
        });
      }
    }
    
    return Promise.resolve({
      ok: false,
      status: 404,
      statusText: 'Not Found',
    });
  };
}

function restoreFetch() {
  globalThis.fetch = originalFetch;
}

describe('src/ai/hf-search.mjs', () => {
  before(() => {
    originalFetch = globalThis.fetch;
    setupMockFetch();
  });

  after(() => {
    restoreFetch();
  });

  describe('getQuantizationLevels', () => {
    it('returns array of quantization levels', () => {
      const levels = getQuantizationLevels();
      assert.ok(Array.isArray(levels));
      assert.equal(levels.length, 6);
      assert.equal(levels[0], 'Q2_K');
      assert.equal(levels[levels.length - 1], 'Q8_0');
    });
  });

  describe('searchModels', () => {
    it('returns array with at least one item containing required fields', async () => {
      const result = await searchModels('llama');
      
      assert.ok(Array.isArray(result.results));
      assert.ok(result.results.length >= 1);
      
      const item = result.results[0];
      assert.ok(item.repo, 'repo field exists');
      assert.ok(item.filename, 'filename field exists');
      assert.ok(item.size !== undefined, 'size field exists');
      assert.ok(item.quantization, 'quantization field exists');
      assert.ok(item.ramNeeded !== undefined, 'ramNeeded field exists');
      assert.ok(typeof item.fitsInRam === 'boolean', 'fitsInRam field exists');
    });

    it('filters by quantization threshold', async () => {
      const result = await searchModels('llama', { quantizationFilter: 'Q4_K_M' });
      
      for (const item of result.results) {
        const itemIdx = QUANTIZATION_LEVELS.indexOf(item.quantization);
        const filterIdx = QUANTIZATION_LEVELS.indexOf('Q4_K_M');
        assert.ok(itemIdx >= filterIdx, `Item quantization ${item.quantization} should be >= Q4_K_M`);
      }
    });

    it('excludes Q2_K and Q3_K when filter is Q4_K_M', async () => {
      const result = await searchModels('llama', { quantizationFilter: 'Q4_K_M' });
      
      for (const item of result.results) {
        assert.notEqual(item.quantization, 'Q2_K', 'Should not include Q2_K');
        assert.notEqual(item.quantization, 'Q3_K', 'Should not include Q3_K');
      }
    });

    it('includes Q2_K when filter is Q2_K', async () => {
      const result = await searchModels('llama', { quantizationFilter: 'Q2_K' });
      
      const hasQ2 = result.results.some(item => item.quantization === 'Q2_K');
      assert.ok(hasQ2, 'Should include Q2_K when filter is Q2_K');
    });

    it('returns pagination metadata', async () => {
      const result = await searchModels('llama', { page: 1, limit: 10 });
      
      assert.ok(result.page !== undefined, 'page field exists');
      assert.ok(result.limit !== undefined, 'limit field exists');
      assert.ok(result.total !== undefined, 'total field exists');
      assert.equal(result.page, 1);
      assert.equal(result.limit, 10);
    });

    it('calculates ramNeeded as fileSize * 1.2', async () => {
      const result = await searchModels('llama');
      
      for (const item of result.results) {
        const expectedRam = Math.ceil(item.size * 1.2);
        assert.equal(item.ramNeeded, expectedRam, 'ramNeeded should be size * 1.2');
      }
    });

    it('returns freeRam from os.freemem()', async () => {
      const result = await searchModels('llama');
      
      assert.ok(result.freeRam !== undefined, 'freeRam field exists');
      assert.ok(result.freeRam > 0, 'freeRam should be positive');
    });

    it('sets fitsInRam based on ramNeeded vs freeRam', async () => {
      const result = await searchModels('llama');
      
      for (const item of result.results) {
        const expectedFits = item.ramNeeded <= result.freeRam;
        assert.equal(item.fitsInRam, expectedFits, 'fitsInRam should match ramNeeded vs freeRam');
      }
    });

    it('returns human-readable size strings', async () => {
      const result = await searchModels('llama');
      
      for (const item of result.results) {
        assert.ok(item.sizeHuman, 'sizeHuman field exists');
        assert.ok(item.ramNeededHuman, 'ramNeededHuman field exists');
        assert.ok(typeof item.sizeHuman === 'string', 'sizeHuman should be string');
      }
    });
  });

  describe('quantization filtering', () => {
    it('default quantization filter is Q4_K_M', () => {
      assert.equal(DEFAULT_QUANTIZATION_THRESHOLD, 'Q4_K_M');
    });

    it('Q4_K_M filter excludes Q2_K and Q3_K', async () => {
      const result = await searchModels('test', { quantizationFilter: 'Q4_K_M' });
      
      const q2Items = result.results.filter(i => i.quantization === 'Q2_K');
      const q3Items = result.results.filter(i => i.quantization === 'Q3_K');
      
      assert.equal(q2Items.length, 0, 'No Q2_K items when filter is Q4_K_M');
      assert.equal(q3Items.length, 0, 'No Q3_K items when filter is Q4_K_M');
    });
  });
});