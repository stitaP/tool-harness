// US0421: Shared kitchen domain — stations, cooks, skills, shifts and prep
// times (epic MF042 "Kitchen allotment and operations").
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under the configured data folder via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 21: kitchen stations: tandoor, curry, Chinese wok, grill,
//            dosa/tiffin, beverages and desserts.
//   line 23: kitchen staff: 1 head chef, 8 cooks with different station skills
//            and shifts (lunch 11:00-16:00, dinner 18:00-23:30).
//   line 59: data in JSON/JSONL files under `data/` (folder set by an
//            environment variable), written atomically. No database server.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/kot.ts (US0413): KitchenStation is imported and extended;
//     the kitchen domain is the owner-supplied station list that KOT routing
//     (routeStation) consumes.
//   - src/modules/roles.ts (US0405): TODO_OWNER, isPlaceholder and the
//     owner-input validation pattern (validateOwnerInputs) are reused here —
//     missing owner values are reported, never silently defaulted.
//
// Owner inputs (never invented; TODO_OWNER placeholder until supplied):
//   - cook names, station skills and skill levels (spec line 23 says 1 head
//     chef + 8 cooks, but the real names/skills come only from the owner)
//   - per-station / per-item prep times
// Station names and shift times ARE given by the spec (lines 21 and 23) and
// are stored in data/kitchen.json as the owner-supplied values.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import type { KitchenStation } from './kot.ts';
import { TODO_OWNER, isPlaceholder } from './roles.ts';

// ---------------------------------------------------------------------------
// Stations.
// ---------------------------------------------------------------------------

/**
 * A kitchen station as defined by the owner (spec line 21). Extends the KOT
 * station (US0413) with an optional default prep time in minutes.
 */
export interface KitchenStationDef extends KitchenStation {
  /** Default prep time for dishes cooked at this station, in minutes. */
  prepMinutes?: number;
  /**
   * Station pause state (spec line 41: the head chef can "pause a station").
   * A paused station receives no new allotted dishes until it is resumed.
   */
  paused?: boolean;
}

// ---------------------------------------------------------------------------
// Shifts.
// ---------------------------------------------------------------------------

/** A kitchen shift, e.g. lunch 11:00-16:00 (spec line 23). Times are "HH:MM". */
export interface KitchenShift {
  id: string;
  label: string;
  start: string;
  end: string;
}

export const SHIFT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isShiftTime(value: unknown): value is string {
  return typeof value === 'string' && SHIFT_TIME_RE.test(value);
}

// ---------------------------------------------------------------------------
// Cooks and skills.
// ---------------------------------------------------------------------------

/** One station skill of a cook: which station, at which level. */
export interface StationSkill {
  stationId: string;
  /** Skill level label, e.g. "senior" — the real levels come from the owner. */
  level: string;
}

export type CookRole = 'head_chef' | 'cook';

export function isCookRole(value: unknown): value is CookRole {
  return value === 'head_chef' || value === 'cook';
}

export interface Cook {
  id: string;
  name: string;
  role: CookRole;
  skills: StationSkill[];
  /** Shift ids this cook works, e.g. ["lunch", "dinner"]. */
  shifts: string[];
}

// ---------------------------------------------------------------------------
// Prep times.
// ---------------------------------------------------------------------------

/** Prep time for a dish (itemId) or a station default, in minutes. */
export interface PrepTime {
  stationId: string;
  itemId?: string;
  minutes: number;
}

// ---------------------------------------------------------------------------
// Kitchen configuration (data/kitchen.json).
// ---------------------------------------------------------------------------

export const KITCHEN_CONFIG_FILE = 'kitchen.json';

export interface KitchenConfig {
  schemaVersion: number;
  kind: string;
  note: string;
  stations: KitchenStationDef[];
  shifts: KitchenShift[];
  cooks: Cook[];
  prepTimes: PrepTime[];
  /**
   * Dotted paths of owner-supplied values that are still missing or
   * placeholders. Empty means the kitchen setup is complete. Computed by
   * validateKitchenConfig; never filled with invented defaults.
   */
  pending: string[];
}

/** Error thrown when a complete kitchen setup is required but owner values are missing. */
export class KitchenValidationError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(`kitchen setup incomplete — missing owner values: ${missing.join(', ')}`);
    this.name = 'KitchenValidationError';
    this.missing = missing;
  }
}

// ---------------------------------------------------------------------------
// Validation — missing / partial owner values are reported, never defaulted.
// ---------------------------------------------------------------------------

function isMissingValue(value: unknown): boolean {
  if (typeof value === 'string') return value === '' || isPlaceholder(value);
  if (typeof value === 'number') return !Number.isFinite(value) || value <= 0;
  return value === undefined || value === null;
}

/**
 * Report which owner-supplied kitchen values are missing or still TODO_OWNER
 * placeholders. Returns dotted field paths; empty means everything is filled.
 * Mirrors validateOwnerInputs (US0405) — the same no-invented-defaults rule.
 */
export function validateKitchenConfig(config: KitchenConfig): string[] {
  const missing: string[] = [];
  const walk = (prefix: string, value: unknown): void => {
    if (Array.isArray(value)) {
      if (value.length === 0) missing.push(prefix);
      value.forEach((item, i) => walk(`${prefix}[${i}]`, item));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k === 'pending' || k === 'note' || k === 'kind' || k === 'schemaVersion') continue;
        walk(prefix ? `${prefix}.${k}` : k, v);
      }
    } else if (isMissingValue(value)) {
      missing.push(prefix);
    }
  };
  walk('stations', config.stations);
  walk('shifts', config.shifts);
  walk('cooks', config.cooks);
  walk('prepTimes', config.prepTimes);
  return missing;
}

/** True when every owner-supplied kitchen value is present (no placeholders). */
export function isKitchenConfigComplete(config: KitchenConfig): boolean {
  return validateKitchenConfig(config).length === 0;
}

/**
 * Structural validation of the kitchen config: ids unique, shift times well
 * formed, cook skills referencing declared stations, prep times positive.
 * Returns a list of problems; empty means structurally valid.
 */
export function checkKitchenConfig(config: KitchenConfig): string[] {
  const problems: string[] = [];
  const stationIds = new Set<string>();
  for (const [i, s] of (config.stations ?? []).entries()) {
    if (!s.id || !s.label) problems.push(`stations[${i}]: id and label are required`);
    if (stationIds.has(s.id)) problems.push(`stations[${i}]: duplicate station id "${s.id}"`);
    stationIds.add(s.id);
    if (s.prepMinutes !== undefined && !(s.prepMinutes > 0)) {
      problems.push(`stations[${i}].prepMinutes: must be a positive number of minutes`);
    }
  }
  const shiftIds = new Set<string>();
  for (const [i, sh] of (config.shifts ?? []).entries()) {
    if (!sh.id || !sh.label) problems.push(`shifts[${i}]: id and label are required`);
    if (shiftIds.has(sh.id)) problems.push(`shifts[${i}]: duplicate shift id "${sh.id}"`);
    shiftIds.add(sh.id);
    if (!isShiftTime(sh.start) || !isShiftTime(sh.end)) {
      problems.push(`shifts[${i}]: start/end must be "HH:MM" 24-hour times`);
    }
  }
  const cookIds = new Set<string>();
  for (const [i, c] of (config.cooks ?? []).entries()) {
    if (!c.id || !c.name) problems.push(`cooks[${i}]: id and name are required`);
    if (cookIds.has(c.id)) problems.push(`cooks[${i}]: duplicate cook id "${c.id}"`);
    cookIds.add(c.id);
    if (!isCookRole(c.role)) problems.push(`cooks[${i}].role: must be "head_chef" or "cook"`);
    for (const [j, sk] of (c.skills ?? []).entries()) {
      if (!stationIds.has(sk.stationId)) {
        problems.push(`cooks[${i}].skills[${j}]: unknown station "${sk.stationId}"`);
      }
      if (!sk.level) problems.push(`cooks[${i}].skills[${j}].level: required`);
    }
    for (const [j, shId] of (c.shifts ?? []).entries()) {
      if (!shiftIds.has(shId)) problems.push(`cooks[${i}].shifts[${j}]: unknown shift "${shId}"`);
    }
  }
  for (const [i, p] of (config.prepTimes ?? []).entries()) {
    if (!stationIds.has(p.stationId)) problems.push(`prepTimes[${i}]: unknown station "${p.stationId}"`);
    if (!(p.minutes > 0)) problems.push(`prepTimes[${i}].minutes: must be a positive number`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Loading and saving.
// ---------------------------------------------------------------------------

/**
 * Load data/kitchen.json through the shared JSON store and compute the
 * `pending` list. Missing file yields an empty (all-pending) config — no
 * defaults are invented. The returned config always carries the explicit
 * pending state so callers can show "waiting for owner input".
 */
export function loadKitchenConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): KitchenConfig {
  const fallback: KitchenConfig = {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'missing',
    stations: [],
    shifts: [],
    cooks: [],
    prepTimes: [],
    pending: [],
  };
  const config = readJson<KitchenConfig>(dir, KITCHEN_CONFIG_FILE, fallback);
  config.pending = validateKitchenConfig(config);
  return config;
}

/**
 * Load the kitchen config and throw a KitchenValidationError when any
 * owner-supplied value is missing or still a TODO_OWNER placeholder.
 * Use this where the kitchen must allot dishes correctly from the start.
 */
export function requireCompleteKitchenConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): KitchenConfig {
  const config = loadKitchenConfig(dir);
  const missing = validateKitchenConfig(config);
  if (missing.length) throw new KitchenValidationError(missing);
  return config;
}

/**
 * Save the kitchen config atomically under the configured data folder
 * (writeJsonAtomic, US0401: temp file + rename, so a crash never leaves a
 * half-written kitchen.json). Recomputes `pending` before writing.
 */
export function saveKitchenConfig(config: KitchenConfig, dir?: string): KitchenConfig {
  const target = dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
  const toWrite: KitchenConfig = { ...config, pending: validateKitchenConfig(config) };
  writeJsonAtomic(target, KITCHEN_CONFIG_FILE, toWrite);
  return toWrite;
}

// ---------------------------------------------------------------------------
// Lookups used by kitchen allotment (built on the owner-supplied values).
// ---------------------------------------------------------------------------

/** Station by id; undefined when the owner has not declared it. */
export function stationById(config: KitchenConfig, stationId: string): KitchenStationDef | undefined {
  return config.stations.find((s) => s.id === stationId);
}

/** Cooks skilled at a station (any level), for allotment. */
export function cooksForStation(config: KitchenConfig, stationId: string): Cook[] {
  return config.cooks.filter((c) => c.skills.some((s) => s.stationId === stationId));
}

// ---------------------------------------------------------------------------
// Station pause state (spec line 41: the head chef can pause a station).
// ---------------------------------------------------------------------------

/** Whether a station is currently paused in the kitchen config. */
export function isStationPaused(config: KitchenConfig, stationId: string): boolean {
  return stationById(config, stationId)?.paused === true;
}

/**
 * Pause or resume a station (head chef action, spec line 41). Returns a new
 * config object; the caller persists it with saveKitchenConfig. Pausing a
 * station does not touch dishes already queued there — it only stops new
 * automatic allotment to that station.
 */
export function setStationPaused(config: KitchenConfig, stationId: string, paused: boolean): KitchenConfig {
  const station = stationById(config, stationId);
  if (!station) throw new KitchenValidationError([`stations: unknown station "${stationId}"`]);
  return {
    ...config,
    stations: config.stations.map((s) => (s.id === stationId ? { ...s, paused } : s)),
  };
}

/** Cooks working a given shift id. */
export function cooksForShift(config: KitchenConfig, shiftId: string): Cook[] {
  return config.cooks.filter((c) => c.shifts.includes(shiftId));
}

/** Prep minutes for an item: item-specific entry first, then station default. */
export function prepMinutesFor(config: KitchenConfig, stationId: string, itemId?: string): number | undefined {
  if (itemId) {
    const exact = config.prepTimes.find((p) => p.stationId === stationId && p.itemId === itemId);
    if (exact) return exact.minutes;
  }
  const stationDefault = config.prepTimes.find((p) => p.stationId === stationId && p.itemId === undefined);
  if (stationDefault) return stationDefault.minutes;
  return stationById(config, stationId)?.prepMinutes;
}

export { TODO_OWNER };
