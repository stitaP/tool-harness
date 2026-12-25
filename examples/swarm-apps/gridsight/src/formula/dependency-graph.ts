/**
 * Dependency graph for formula evaluation (US0023).
 *
 * Edges are stored as `from -> to`, where `from` is the dependent cell (the
 * cell holding the formula) and `to` is the dependency (the referenced cell).
 *
 * `getDependents(cell)` therefore returns the cells that must be recalculated
 * when `cell` changes.
 */

import type { CellAddress } from '../grid/types.ts';

/** Stable key for a cell address. Sheet name is part of the key. */
export function addressKey(address: CellAddress): string {
  const sheet = address.sheet ?? '';
  return `${sheet}!${address.row}:${address.col}`;
}

/** Copy an address so callers cannot mutate the graph's internal state. */
export function cloneAddress(address: CellAddress): CellAddress {
  const copy: CellAddress = { row: address.row, col: address.col };
  if (address.sheet !== undefined) copy.sheet = address.sheet;
  if (address.rowAbsolute !== undefined) copy.rowAbsolute = address.rowAbsolute;
  if (address.colAbsolute !== undefined) copy.colAbsolute = address.colAbsolute;
  return copy;
}

export class DependencyGraph {
  /** from key -> set of dependency keys */
  private edges: Map<string, Set<string>> = new Map();
  /** dependency key -> set of dependent keys */
  private reverseEdges: Map<string, Set<string>> = new Map();
  /** key -> canonical address */
  private addresses: Map<string, CellAddress> = new Map();
  /** spill origin key -> precedent keys it depends on */
  private spillOrigins: Map<string, Set<string>> = new Map();

  /** Register an edge: `from` depends on `to`. */
  addEdge(from: CellAddress, to: CellAddress): void {
    const fromKey = addressKey(from);
    const toKey = addressKey(to);
    this.remember(from);
    this.remember(to);

    let deps = this.edges.get(fromKey);
    if (!deps) {
      deps = new Set<string>();
      this.edges.set(fromKey, deps);
    }
    deps.add(toKey);

    let dependents = this.reverseEdges.get(toKey);
    if (!dependents) {
      dependents = new Set<string>();
      this.reverseEdges.set(toKey, dependents);
    }
    dependents.add(fromKey);
  }

  /** Cells that depend on `cell` (i.e. must be recalculated when it changes). */
  getDependents(cell: CellAddress): Set<CellAddress> {
    const result = new Set<CellAddress>();
    const keys = this.reverseEdges.get(addressKey(cell));
    if (!keys) return result;
    for (const key of keys) {
      const address = this.addresses.get(key);
      if (address) result.add(cloneAddress(address));
    }
    return result;
  }

  /** Cells that `cell` depends on. */
  getDependencies(cell: CellAddress): Set<CellAddress> {
    const result = new Set<CellAddress>();
    const keys = this.edges.get(addressKey(cell));
    if (!keys) return result;
    for (const key of keys) {
      const address = this.addresses.get(key);
      if (address) result.add(cloneAddress(address));
    }
    return result;
  }

  /**
   * Detect a cycle reachable from `startCell` by following dependency edges.
   * Returns the cycle path (first cell repeated at the end) or null.
   */
  detectCycle(startCell: CellAddress): CellAddress[] | null {
    const startKey = addressKey(startCell);
    this.remember(startCell);
    const startAddress = this.addresses.get(startKey) ?? cloneAddress(startCell);
    const path: CellAddress[] = [cloneAddress(startAddress)];
    const visited = new Set<string>([startKey]);

    for (const nextKey of this.edges.get(startKey) ?? []) {
      const found = this.walk(nextKey, startKey, path, visited);
      if (found) return found;
    }
    return null;
  }

  /**
   * Register a dynamic-array spill origin and the precedent cells it reads.
   * The origin depends on every precedent, so a change to a precedent marks
   * the origin for recalculation (and therefore a possible spill resize).
   */
  addSpillOrigin(origin: CellAddress, precedents: CellAddress[]): void {
    const originKey = addressKey(origin);
    this.remember(origin);
    let deps = this.spillOrigins.get(originKey);
    if (!deps) {
      deps = new Set<string>();
      this.spillOrigins.set(originKey, deps);
    }
    for (const precedent of precedents) {
      const precedentKey = addressKey(precedent);
      deps.add(precedentKey);
      this.remember(precedent);
      this.addEdge(origin, precedent);
    }
  }

  /**
   * Called when the value of a precedent cell changed.
   * Returns the spill origins that must be recalculated (and therefore
   * resized) because they depend on the changed cell.
   */
  onPrecedentChange(origin: CellAddress): CellAddress[] {
    const changedKey = addressKey(origin);
    const affected: CellAddress[] = [];
    for (const [originKey, precedents] of this.spillOrigins) {
      if (!precedents.has(changedKey)) continue;
      const address = this.addresses.get(originKey);
      if (address) affected.push(cloneAddress(address));
    }
    return affected;
  }

  /** All registered spill origins. */
  getSpillOrigins(): CellAddress[] {
    const result: CellAddress[] = [];
    for (const originKey of this.spillOrigins.keys()) {
      const address = this.addresses.get(originKey);
      if (address) result.push(cloneAddress(address));
    }
    return result;
  }

  /** Remove a single edge. */
  removeEdge(from: CellAddress, to: CellAddress): void {
    const fromKey = addressKey(from);
    const toKey = addressKey(to);
    this.edges.get(fromKey)?.delete(toKey);
    this.reverseEdges.get(toKey)?.delete(fromKey);
  }

  /** Remove every edge that starts at `cell`. */
  removeDependencies(cell: CellAddress): void {
    const key = addressKey(cell);
    const deps = this.edges.get(key);
    if (!deps) return;
    for (const dep of deps) this.reverseEdges.get(dep)?.delete(key);
    this.edges.delete(key);
  }

  /** Remove the whole graph. */
  clear(): void {
    this.edges.clear();
    this.reverseEdges.clear();
    this.addresses.clear();
    this.spillOrigins.clear();
  }

  /** All edges as `[from, to]` address pairs. */
  getEdges(): Array<[CellAddress, CellAddress]> {
    const result: Array<[CellAddress, CellAddress]> = [];
    for (const [fromKey, deps] of this.edges) {
      const from = this.addresses.get(fromKey);
      if (!from) continue;
      for (const depKey of deps) {
        const to = this.addresses.get(depKey);
        if (to) result.push([cloneAddress(from), cloneAddress(to)]);
      }
    }
    return result;
  }

  private remember(address: CellAddress): void {
    const key = addressKey(address);
    if (!this.addresses.has(key)) this.addresses.set(key, cloneAddress(address));
  }

  private walk(
    currentKey: string,
    startKey: string,
    path: CellAddress[],
    visited: Set<string>
  ): CellAddress[] | null {
    if (currentKey === startKey) {
      const start = this.addresses.get(startKey);
      return [...path, cloneAddress(start ?? { row: 0, col: 0 })];
    }
    if (visited.has(currentKey)) return null;
    visited.add(currentKey);

    const current = this.addresses.get(currentKey);
    if (current) path.push(cloneAddress(current));

    for (const nextKey of this.edges.get(currentKey) ?? []) {
      const found = this.walk(nextKey, startKey, path, visited);
      if (found) return found;
    }

    path.pop();
    return null;
  }
}

export default DependencyGraph;
