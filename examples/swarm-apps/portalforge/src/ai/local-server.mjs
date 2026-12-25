// US0313: Local llama.cpp server lifecycle management
// Manages starting, stopping, and monitoring a local llama-server process

import { spawn } from 'node:child_process';
import { freemem, cpus } from 'node:os';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { listDownloadedModels } from './model-download.mjs';

// Default values - TODO_OWNER: configure these from actual llama.cpp install
const DEFAULT_CONTEXT_SIZE = 4096;
const DEFAULT_THREADS = Math.max(1, cpus().length - 1);
const DEFAULT_SAFETY_MARGIN = 1024 * 1024 * 1024; // 1 GB
const LLAMA_SERVER_PATH = process.env.LLAMA_SERVER_PATH || '/usr/local/bin/llama-server';

/**
 * Find a free port by binding to port 0.
 * @returns {Promise<number>} The assigned free port
 */
export async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

/**
 * Get free RAM in bytes.
 * @returns {number} Free RAM in bytes
 */
export function getFreeRam() {
  return freemem();
}

/**
 * Validate that a model can fit in available RAM.
 * @param {Object} model - Model object with ramNeeded property
 * @param {number} safetyMargin - Safety margin in bytes (default: 1 GB)
 * @throws {Error} If model cannot fit in RAM
 */
export function validateRam(model, safetyMargin = DEFAULT_SAFETY_MARGIN) {
  const freeRam = getFreeRam();
  const availableRam = Math.max(0, freeRam - safetyMargin);
  
  if (model.ramNeeded > availableRam) {
    throw new Error(
      `Model requires ${model.ramNeeded} bytes, but only ${availableRam} bytes available after safety margin`
    );
  }
}

/**
 * LocalServerManager class for managing llama-server lifecycle.
 */
export class LocalServerManager {
  constructor(options = {}) {
    this.serverPath = options.serverPath || LLAMA_SERVER_PATH;
    this.safetyMargin = options.safetyMargin || DEFAULT_SAFETY_MARGIN;
    this.defaultContextSize = options.defaultContextSize || DEFAULT_CONTEXT_SIZE;
    this.defaultThreads = options.defaultThreads || DEFAULT_THREADS;
    
    // Server state
    this.process = null;
    this.port = null;
    this.startTime = null;
    this.modelId = null;
    this.tokensPerSecond = 0;
  }

  /**
   * Get the current server status.
   * @returns {Object} Status object with PID, port, uptime, health, tokens/s
   */
  getStatus() {
    const uptime = this.startTime ? (Date.now() - this.startTime) / 1000 : 0;
    return {
      pid: this.process?.pid || null,
      port: this.port,
      uptime,
      health: this.health,
      tokensPerSecond: this.tokensPerSecond,
      running: !!this.process,
    };
  }

  /**
   * Start a local llama-server for the given model.
   * @param {string} modelId - Model ID from downloaded models
   * @param {number} contextSize - Context size (default: 4096)
   * @param {number} threads - Thread count (default: CPU cores - 1)
   * @returns {Promise<Object>} Status object
   */
  async start(modelId, contextSize, threads) {
    // Get model info
    const models = await listDownloadedModels();
    const model = models.find(m => m.id === modelId);
    
    if (!model) {
      throw new Error(`Model not found: ${modelId}`);
    }

    // Validate RAM
    validateRam(model, this.safetyMargin);

    // Find free port
    const port = await findFreePort();

    // Build command arguments
    const ctx = contextSize || this.defaultContextSize;
    const th = threads || this.defaultThreads;
    
    const args = [
      '-m', model.path,
      '-c', String(ctx),
      '-t', String(th),
      '--port', String(port),
    ];

    // Spawn the server
    this.process = spawn(this.serverPath, args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.port = port;
    this.startTime = Date.now();
    this.modelId = modelId;
    this.health = 'starting';
    this.tokensPerSecond = 0;

    // Handle process events
    this.process.on('error', (err) => {
      this.health = 'error';
      this.process = null;
    });

    this.process.on('exit', (code) => {
      this.health = 'stopped';
      this.process = null;
    });

    // Wait for health check
    await this._waitForHealth();

    return this.getStatus();
  }

  /**
   * Wait for the server to become healthy.
   * @private
   */
  async _waitForHealth() {
    const maxAttempts = 10;
    const delay = 500;
    
    for (let i = 0; i < maxAttempts; i++) {
      try {
        await this.healthCheck(this.port);
        this.health = 'healthy';
        return;
      } catch {
        await new Promise(r => setTimeout(r, delay));
      }
    }
    
    this.health = 'unhealthy';
  }

  /**
   * Perform health check via POST /completion.
   * @param {number} port - Server port
   * @returns {Promise<boolean>} True if healthy
   */
  async healthCheck(port) {
    const response = await fetch(`http://localhost:${port}/completion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Hello',
        n_predict: 1,
        temperature: 0,
      }),
    });

    if (!response.ok) {
      throw new Error(`Health check failed: ${response.status}`);
    }

    return true;
  }

  /**
   * Get tokens per second by timing a completion.
   * @param {number} port - Server port
   * @returns {Promise<number>} Tokens per second
   */
  async getTokensPerSecond(port) {
    const startTime = Date.now();
    
    const response = await fetch(`http://localhost:${port}/completion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Hello',
        n_predict: 10,
        temperature: 0,
      }),
    });

    const endTime = Date.now();
    const elapsed = (endTime - startTime) / 1000; // seconds
    
    if (!response.ok || elapsed === 0) {
      return 0;
    }

    // Estimate tokens (rough approximation)
    const estimatedTokens = 10;
    return estimatedTokens / elapsed;
  }

  /**
   * Poll the server for updated tokens per second.
   */
  async poll() {
    if (!this.port || !this.process) return;
    
    try {
      this.tokensPerSecond = await this.getTokensPerSecond(this.port);
    } catch {
      this.health = 'unhealthy';
    }
  }

  /**
   * Stop the server.
   */
  stop() {
    if (this.process) {
      this.process.kill();
      this.process = null;
      this.health = 'stopped';
      this.port = null;
      this.modelId = null;
      this.tokensPerSecond = 0;
    }
  }
}

// Singleton instance for the routes
let serverInstance = null;

/**
 * Get or create the server instance.
 * @returns {LocalServerManager}
 */
export function getServerInstance() {
  if (!serverInstance) {
    serverInstance = new LocalServerManager();
  }
  return serverInstance;
}

export default LocalServerManager;