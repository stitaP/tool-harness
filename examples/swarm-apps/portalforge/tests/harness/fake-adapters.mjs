// US0331: Fake adapter registry for deterministic e2e tests.
// When process.env.TEST_MODE === '1', getAdapter() returns the registered
// fake instead of the real adapter, so e2e tests run without external
// dependencies (Hugging Face, NVIDIA, llama.cpp, Playwright, ffmpeg).
//
// Every fake adapter must export the same interface as its real counterpart
// in src/adapters/ (or the module it replaces, e.g. src/ai/hf-search.mjs).

const fakes = new Map();
const reals = new Map();

/**
 * True when tests run in fake mode.
 * @returns {boolean}
 */
export function isTestMode() {
  return process.env.TEST_MODE === '1';
}

/**
 * Register a fake adapter for a name. The real adapter is kept so it can be
 * restored with resetAdapters().
 *
 * @param {string} name - adapter name, e.g. 'huggingface'
 * @param {object} fake - the fake adapter (same interface as the real one)
 * @param {object} [real] - the real adapter; when omitted the previously
 *   registered real (or the current value of getAdapter) is kept
 */
export function registerAdapter(name, fake, real) {
  if (!reals.has(name) && real) reals.set(name, real);
  fakes.set(name, fake);
}

/**
 * Register the real adapter for a name (used when TEST_MODE is off, or to
 * restore after resetAdapters()).
 * @param {string} name
 * @param {object} real
 */
export function registerRealAdapter(name, real) {
  reals.set(name, real);
}

/**
 * Get the adapter for a name: the fake when TEST_MODE=1 and a fake is
 * registered, otherwise the real one.
 *
 * @param {string} name
 * @returns {object|undefined}
 */
export function getAdapter(name) {
  if (isTestMode() && fakes.has(name)) return fakes.get(name);
  return reals.get(name) ?? fakes.get(name);
}

/**
 * List the names of all registered adapters (fakes and reals).
 * @returns {string[]}
 */
export function listAdapters() {
  return [...new Set([...reals.keys(), ...fakes.keys()])];
}

/**
 * Remove all registered fakes (and reals). Mainly for tests of the registry
 * itself.
 */
export function resetAdapters() {
  fakes.clear();
  reals.clear();
}

export default {
  isTestMode,
  registerAdapter,
  registerRealAdapter,
  getAdapter,
  listAdapters,
  resetAdapters,
};
