/**
 * Function registry for formula evaluation (US0023).
 *
 * A registered implementation has the signature:
 *   (args: CellValue[], context: EvalContext) => CellValue
 */

import type { CellValue } from '../grid/types.ts';
import type { EvalContext } from './evaluator.ts';

export type FunctionImpl = (args: CellValue[], context: EvalContext) => CellValue;

export class FunctionRegistry {
  private functions: Map<string, FunctionImpl> = new Map();

  /** Register (or replace) a function implementation. Names are case-insensitive. */
  register(name: string, impl: FunctionImpl): void {
    if (!name) throw new Error('Function name must not be empty');
    if (typeof impl !== 'function') throw new Error(`Function "${name}" must be implemented by a function`);
    this.functions.set(name.toUpperCase(), impl);
  }

  /** Look up a function implementation; undefined when not registered. */
  get(name: string): FunctionImpl | undefined {
    return this.functions.get(name.toUpperCase());
  }

  /** Whether a function is registered. */
  has(name: string): boolean {
    return this.functions.has(name.toUpperCase());
  }

  /** Registered function names, upper-cased and sorted. */
  list(): string[] {
    return Array.from(this.functions.keys()).sort();
  }

  /** Remove a registered function. */
  unregister(name: string): boolean {
    return this.functions.delete(name.toUpperCase());
  }

  /** Remove all registered functions. */
  clear(): void {
    this.functions.clear();
  }
}

export default FunctionRegistry;
