// US0428: Multi-cuisine kitchen station configuration (epic MF042
// "Kitchen allotment and operations").
//
// Server side of the kitchen station configuration screen
// (apps/console/public/kitchen/stations.js). Lets the kitchen manager:
//   1. see all station groups (spec line 21: tandoor, curry, Chinese wok,
//      grill, dosa/tiffin, beverages, desserts),
//   2. set a station active or paused (spec line 41: head chef can pause a
//      station — a paused station receives no new allotted dishes),
//   3. assign cooks to a station by skill (cook must have a skill entry for
//      that station, from src/modules/kitchen.ts US0421),
//   4. persist the configuration under the data folder (JSON, atomic write).
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kitchen.ts (US0421): KitchenStationDef, KitchenConfig,
//     loadKitchenConfig, saveKitchenConfig, isStationPaused, cooksForStation.
//   - src/lib/jsonStore.ts (US0401): readJson / writeJsonAtomic persistence.
//
// Owner inputs (never invented): cook names/skills and shift boundaries come
// from data/kitchen.json (US0421). Station names ARE given by spec line 21
// and are the built-in defaults below.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../../lib/jsonStore.ts';
import { loadKitchenConfig, cooksForStation, isStationPaused } from '../../modules/kitchen.ts';
import type { KitchenStationDef, KitchenConfig, Cook } from '../../modules/kitchen.ts';

// ---------------------------------------------------------------------------
// Station groups (spec line 21 — the owner-supplied station list).
// ---------------------------------------------------------------------------

export type StationState = 'active' | 'paused';

export function isStationState(value: unknown): value is StationState {
  return value === 'active' || value === 'paused';
}

/** Built-in station groups from spec line 21 (used when kitchen.json is absent). */
export const DEFAULT_STATIONS: KitchenStationDef[] = [
  { id: 'tandoor', label: 'Tandoor', cuisine: 'Indian', paused: false },
  { id: 'curry', label: 'Curry', cuisine: 'Indian', paused: false },
  { id: 'chinese_wok', label: 'Chinese Wok', cuisine: 'Chinese', paused: false },
  { id: 'grill', label: 'Grill', cuisine: 'Grill', paused: false },
  { id: 'dosa_tiffin', label: 'Dosa/Tiffin', cuisine: 'South Indian', paused: false },
  { id: 'beverages', label: 'Beverages', cuisine: 'Beverages', paused: false },
  { id: 'desserts', label: 'Desserts', cuisine: 'Desserts', paused: false },
];

export const STATION_CONFIG_FILE = 'kitchen-stations.json';

// ---------------------------------------------------------------------------
// Persisted station configuration state.
// ---------------------------------------------------------------------------

export interface StationConfigState {
  schemaVersion: number;
  kind: string;
  /** Station definitions with live active/paused state (overrides merged). */
  stations: KitchenStationDef[];
  /** stationId -> assigned cook ids (validated by skill). */
  assignments: Record<string, string[]>;
}

function defaultState(): StationConfigState {
  return {
    schemaVersion: 1,
    kind: 'kitchen-stations',
    stations: DEFAULT_STATIONS.map((s) => ({ ...s })),
    assignments: {},
  };
}

function defaultDir(): string {
  return getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}

/**
 * Load the station configuration. Station groups come from data/kitchen.json
 * when present (US0421 owner-supplied values win), otherwise from the
 * spec-line-21 defaults. Active/paused state and cook assignments are merged
 * from the persisted overrides file (kitchen-stations.json).
 */
export function loadStationConfig(dir: string = defaultDir()): StationConfigState {
  const base = defaultState();
  let stations = base.stations;
  try {
    const kitchen: KitchenConfig = loadKitchenConfig(dir);
    if (kitchen.stations && kitchen.stations.length > 0) stations = kitchen.stations;
  } catch {
    stations = base.stations;
  }
  const overrides = readJson<Partial<StationConfigState>>(dir, STATION_CONFIG_FILE, {});
  const state: StationConfigState = {
    schemaVersion: 1,
    kind: 'kitchen-stations',
    stations: stations.map((s) => ({ ...s })),
    assignments: { ...(overrides.assignments ?? {}) },
  };
  for (const ov of overrides.stations ?? []) {
    const target = state.stations.find((s) => s.id === ov.id);
    if (target && ov.paused !== undefined) target.paused = ov.paused === true;
  }
  return state;
}

/** Persist the station configuration atomically under the data folder. */
export function saveStationConfig(state: StationConfigState, dir: string = defaultDir()): StationConfigState {
  writeJsonAtomic(dir, STATION_CONFIG_FILE, state);
  return state;
}

/**
 * Undo (card "HOW TO UNDO IT"): restore the default station configuration and
 * clear all overrides — every station active, no cook assignments.
 */
export function restoreDefaultStationConfig(dir: string = defaultDir()): StationConfigState {
  const state = defaultState();
  writeJsonAtomic(dir, STATION_CONFIG_FILE, state);
  return state;
}

// ---------------------------------------------------------------------------
// Step 1 — render all station groups.
// ---------------------------------------------------------------------------

/** View model of one station group for the configuration screen. */
export interface StationGroupView {
  id: string;
  label: string;
  cuisine: string;
  state: StationState;
  paused: boolean;
  assignedCooks: string[];
}

/** Render every station group (the screen shows one card per group). */
export function renderStationGroups(state: StationConfigState): StationGroupView[] {
  return state.stations.map((s) => ({
    id: s.id,
    label: s.label,
    cuisine: (s as { cuisine?: string }).cuisine ?? '',
    state: s.paused === true ? 'paused' : 'active',
    paused: s.paused === true,
    assignedCooks: [...(state.assignments[s.id] ?? [])],
  }));
}

// ---------------------------------------------------------------------------
// Step 2 — set station active or paused.
// ---------------------------------------------------------------------------

export function stationById(state: StationConfigState, stationId: string): KitchenStationDef | undefined {
  return state.stations.find((s) => s.id === stationId);
}

/**
 * Set a station active or paused. Returns a new state; persist with
 * saveStationConfig. Pausing stops new allotment to the station (see
 * stationAcceptsNewAllotment) but never touches dishes already queued.
 */
export function setStationState(
  state: StationConfigState,
  stationId: string,
  stationState: StationState,
): StationConfigState {
  if (!isStationState(stationState)) {
    throw new Error(`unknown station state "${stationState}" — expected "active" or "paused"`);
  }
  const station = stationById(state, stationId);
  if (!station) throw new Error(`unknown station "${stationId}"`);
  return {
    ...state,
    stations: state.stations.map((s) => (s.id === stationId ? { ...s, paused: stationState === 'paused' } : s)),
  };
}

/**
 * Whether a station accepts new allotment right now. A paused station blocks
 * new allotment (this is the propagation to the kitchen queue: allotment code
 * checks this before assigning a dish to the station).
 */
export function stationAcceptsNewAllotment(state: StationConfigState, stationId: string): boolean {
  const station = stationById(state, stationId);
  return station !== undefined && station.paused !== true;
}

/** KitchenConfig view of the state, for allotment helpers that need it. */
export function stationStateAsConfig(state: StationConfigState): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'station configuration state',
    stations: state.stations,
    shifts: [],
    cooks: [],
    prepTimes: [],
    pending: [],
  };
}

// ---------------------------------------------------------------------------
// Step 3 — assign cooks by skill.
// ---------------------------------------------------------------------------

export interface AssignCookResult {
  ok: boolean;
  stationId: string;
  cookId: string;
  reason: string;
}

/** True when the cook has a skill entry for the station (any level). */
export function cookHasStationSkill(kitchen: KitchenConfig, cookId: string, stationId: string): boolean {
  const cook = kitchen.cooks.find((c) => c.id === cookId);
  return cook !== undefined && cook.skills.some((s) => s.stationId === stationId);
}

/**
 * Assign a cook to a station. The assignment is only accepted when the cook
 * is declared in the kitchen config AND has a skill for that station
 * (skill validation). Returns a new state on success; the caller persists it.
 */
export function assignCook(
  state: StationConfigState,
  kitchen: KitchenConfig,
  stationId: string,
  cookId: string,
): { state: StationConfigState; result: AssignCookResult } {
  if (!stationById(state, stationId)) {
    return {
      state,
      result: { ok: false, stationId, cookId, reason: `unknown station "${stationId}"` },
    };
  }
  const cook: Cook | undefined = kitchen.cooks.find((c) => c.id === cookId);
  if (!cook) {
    return {
      state,
      result: { ok: false, stationId, cookId, reason: `unknown cook "${cookId}"` },
    };
  }
  if (!cookHasStationSkill(kitchen, cookId, stationId)) {
    return {
      state,
      result: {
        ok: false,
        stationId,
        cookId,
        reason: `cook "${cook.name}" has no skill for station "${stationId}"`,
      },
    };
  }
  const current = state.assignments[stationId] ?? [];
  if (current.includes(cookId)) {
    return { state, result: { ok: true, stationId, cookId, reason: 'already assigned' } };
  }
  const next: StationConfigState = {
    ...state,
    assignments: { ...state.assignments, [stationId]: [...current, cookId] },
  };
  return { state: next, result: { ok: true, stationId, cookId, reason: `assigned ${cook.name} to ${stationId}` } };
}

/** Remove a cook from a station. */
export function unassignCook(state: StationConfigState, stationId: string, cookId: string): StationConfigState {
  const current = state.assignments[stationId] ?? [];
  return {
    ...state,
    assignments: { ...state.assignments, [stationId]: current.filter((id) => id !== cookId) },
  };
}

/** Cooks skilled at a station (from the kitchen config), for the screen picker. */
export function skilledCooksForStation(kitchen: KitchenConfig, stationId: string): Cook[] {
  return cooksForStation(kitchen, stationId);
}

/** Pause state as seen through the shared kitchen module (queue propagation). */
export function isPausedViaKitchenModule(state: StationConfigState, stationId: string): boolean {
  return isStationPaused(stationStateAsConfig(state), stationId);
}
