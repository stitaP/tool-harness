/**
 * Function registry for GridSight spreadsheet engine (US00212).
 * 
 * This module provides a unified registry that combines core functions
 * with extended math, statistical, logical, and text functions.
 * 
 * Total: 60+ functions covering all categories specified in the design.
 */

import { FunctionRegistry } from '../formula/function-registry.ts';
import { registerCoreFunctions } from './core.ts';
import { registerMathFunctions } from './math.mjs';
import { registerStatisticalFunctions } from './statistical.mjs';
import { registerLogicalFunctions } from './logical.mjs';
import { registerTextFunctions } from './text.mjs';

/**
 * Create a fully populated function registry with all 60+ functions.
 * @returns FunctionRegistry with all functions registered
 */
export function createFullRegistry() {
  const registry = new FunctionRegistry();
  
  // Register core functions (from US0024)
  registerCoreFunctions(registry);
  
  // Register extended math functions
  registerMathFunctions(registry);
  
  // Register extended statistical functions
  registerStatisticalFunctions(registry);
  
  // Register extended logical functions
  registerLogicalFunctions(registry);
  
  // Register extended text functions
  registerTextFunctions(registry);
  
  return registry;
}

/**
 * Get the list of all registered function names (uppercase, sorted).
 * @param registry - The function registry
 * @returns Array of function names
 */
export function listAllFunctions(registry) {
  return registry.list();
}

/**
 * Check if a function is registered.
 * @param registry - The function registry
 * @param name - Function name (case-insensitive)
 * @returns true if registered
 */
export function hasFunction(registry, name) {
  return registry.has(name);
}

/**
 * Get a function implementation by name.
 * @param registry - The function registry
 * @param name - Function name (case-insensitive)
 * @returns Function implementation or undefined
 */
export function getFunction(registry, name) {
  return registry.get(name);
}

export default createFullRegistry;