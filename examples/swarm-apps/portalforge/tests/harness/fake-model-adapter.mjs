// US0335: Fake model adapter for deterministic AI exploration tests.
// Returns scripted tool calls for: navigate, click, fill, wait, screenshot, extractNetwork
// Used to simulate AI agent behavior during exploration phase testing.

/**
 * Get default scripted tool calls for exploration testing.
 * Simulates: navigate to home, click menu, fill form, submit, extract network
 * @returns {Array} Array of tool call objects
 */
export function getDefaultExplorationToolCalls() {
  return [
    { type: 'navigate', url: 'http://localhost:4701/' },
    { type: 'click', selector: '#menu-button' },
    { type: 'fill', selector: '#search-input', value: 'test query' },
    { type: 'click', selector: '#submit-button' },
    { type: 'wait', ms: 100 },
    { type: 'screenshot' },
    { type: 'extractNetwork' },
  ];
}

/**
 * Create a fake model adapter that returns deterministic tool call sequences.
 * 
 * @param {object} [config]
 * @param {Array} [config.toolCalls] - Array of scripted tool calls to return in sequence
 * @returns {object} Fake model adapter with methods for AI agent simulation
 */
export function createFakeModelAdapter(config = {}) {
  const toolCalls = config.toolCalls ?? [];
  let callIndex = 0;

  /**
   * Get the next scripted tool call in sequence.
   * @returns {object|null} The next tool call or null if exhausted
   */
  function generateToolCall() {
    if (callIndex >= toolCalls.length) {
      return null;
    }
    return toolCalls[callIndex++];
  }

  /**
   * Reset the call index to start from the beginning.
   */
  function reset() {
    callIndex = 0;
  }

  return {
    name: 'fake-model',
    generateToolCall,
    reset,
  };
}

/**
 * Create a default fake model adapter with standard exploration steps.
 * @returns {object} Fake model adapter configured for exploration testing
 */
export function createDefaultExplorationAdapter() {
  return createFakeModelAdapter({
    toolCalls: getDefaultExplorationToolCalls(),
  });
}

export default createFakeModelAdapter;