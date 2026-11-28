// US0431: Station mapping foundation for the menu (epic MF043 / E4).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 21: kitchen stations: tandoor, curry, Chinese wok, grill,
//            dosa/tiffin, beverages and desserts.
//   line 73: order types dine-in, takeaway, delivery, online.
//
// Reuse (owner's rule — import and re-export, do not redefine):
//   - src/modules/kot.ts (US0413): KitchenStation, DEFAULT_STATIONS.
//   - src/modules/kitchen.ts (US0421, E3-S1): KitchenStationDef and the
//     owner-supplied station list in data/kitchen.json. The E3-S1 station
//     definitions stay intact; this module only reads/re-exports them and
//     adds the menu-side lookup + persistence in data/stations.json.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import type { KitchenStation } from './kot.ts';
import type { KitchenStationDef } from './kitchen.ts';

// Re-export the E3-S1 station types so menu code imports one place.
export type { KitchenStation, KitchenStationDef } from './kot.ts';
export type { KitchenStationDef as KitchenStationDefinition } from './kitchen.ts';
export { DEFAULT_STATIONS as KOT_DEFAULT_STATIONS } from './kot.ts';
// (KOT_DEFAULT_STATIONS is re-exported once, above.)

// ---------------------------------------------------------------------------
// Station registry (menu side).
// ---------------------------------------------------------------------------

/** File under data/ holding the station registry used by the menu. */
export const STATIONS_FILE = 'stations.json';

/**
 * The station ids defined by E3-S1 (spec line 21, stored in data/kitchen.json).
 * TODO_OWNER: real station display labels beyond the spec names — asked on
 * ticket US0431; the spec names are used until the owner answers.
 */
export const STATION_IDS = [
  'tandoor',
  'curry',
  'chinese-wok',
  'grill',
  'dosa-tiffin',
  'beverages',
  'desserts',
] as const;

export type StationId = (typeof STATION_IDS)[number];

export function isStationId(value: unknown): value is StationId {
  return typeof value === 'string' && (STATION_IDS as readonly string[]).includes(value);
}

/** Station registry record persisted in data/stations.json. */
export interface StationRecord extends KitchenStation {
  /** Cuisine group label, e.g. "Indian" for tandoor/curry (TODO_OWNER). */
  cuisine?: string;
}

export interface StationsFile {
  schemaVersion: number;
  kind: 'stations';
  stations: StationRecord[];
}

/** Default registry: the E3-S1 stations from the spec (line 21). */
export function defaultStations(): StationRecord[] {
  return STATION_IDS.map((id) => ({ id, label: labelFor(id) }));
}

function labelFor(id: string): string {
  return id
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function isKnownStation(stations: readonly { id: string }[], stationId: string): boolean {
  return stations.some((s) => s.id === stationId);
}

/** Error thrown when a menu item is mapped to an unknown station. */
export class UnknownStationError extends Error {
  readonly stationId: string;
  constructor(stationId: string) {
    super(`Unknown kitchen station: ${stationId}`);
    this.name = 'UnknownStationError';
    this.stationId = stationId;
  }
}

/**
 * Station mapping lookup: the station a menu item is cooked at.
 * Throws UnknownStationError when the item is mapped to an unknown station.
 */
export function stationForMenuItem(
  item: { stationId: string },
  stations: readonly { id: string }[],
): { id: string } {
  const station = stations.find((s) => s.id === item.stationId);
  if (!station) {
    throw new UnknownStationError(item.stationId);
  }
  return station;
}

// ---------------------------------------------------------------------------
// Persistence (data/stations.json).
// ---------------------------------------------------------------------------

export function loadStations(dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR })): StationRecord[] {
  const file = readJson<StationsFile>(dir, STATIONS_FILE);
  if (file && Array.isArray(file.stations)) return file.stations;
  return defaultStations();
}

export function saveStations(stations: StationRecord[], dir?: string): StationRecord[] {
  const target = dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
  const toWrite: StationsFile = { schemaVersion: 1, kind: 'stations', stations };
  writeJsonAtomic(target, STATIONS_FILE, toWrite);
  return stations;
}
