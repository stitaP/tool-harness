// US0431: Menu items with kitchen station mapping (epic MF043 / E4).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 25: menu of about 80 items with variants, add-ons and recipes;
//            prices in INR with GST at 5%.
//   line 73: order types dine-in, takeaway, delivery, online.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/orders.ts (US0411/US0412): OrderType / ORDER_TYPES /
//     isOrderType are imported for the availability fields.
//   - src/modules/stations.ts (US0431): station registry, stationForMenuItem.
//
// Owner inputs (never invented; TODO_OWNER placeholder until supplied):
//   - real menu item names, descriptions and prices in INR — asked on
//     ticket US0431. data/menu.json ships with placeholder items only.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import { ORDER_TYPES, isOrderType } from './orders.ts';
import type { OrderType } from './orders.ts';
import { stationForMenuItem, UnknownStationError } from './stations.ts';
import type { StationRecord } from './stations.ts';

export { UnknownStationError } from './stations.ts';

// ---------------------------------------------------------------------------
// Availability per order type (spec line 73).
// ---------------------------------------------------------------------------

/**
 * Explicit per-order-type availability booleans. Keys are exactly the four
 * order types from src/modules/orders.ts: dine-in, takeaway, delivery, online.
 */
export interface MenuAvailability {
  'dine-in': boolean;
  takeaway: boolean;
  delivery: boolean;
  online: boolean;
}

export function isMenuAvailability(value: unknown): value is MenuAvailability {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return ORDER_TYPES.every((t) => typeof v[t] === 'boolean');
}

export function availabilityFor(orderTypes: readonly OrderType[]): MenuAvailability {
  const availability = {} as Record<OrderType, boolean>;
  for (const t of ORDER_TYPES) availability[t] = orderTypes.includes(t);
  return availability as MenuAvailability;
}

// ---------------------------------------------------------------------------
// Menu item schema.
// ---------------------------------------------------------------------------

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  /** Price in INR (spec line 25; GST 5% is added at billing, not here). */
  price: number;
  /** Kitchen station this item is cooked at (station mapping). */
  stationId: string;
  /** Explicit availability for each order type (spec line 73). */
  availability: MenuAvailability;
}

export function isMenuItem(value: unknown): value is MenuItem {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.description === 'string' &&
    typeof v.price === 'number' &&
    typeof v.stationId === 'string' &&
    isMenuAvailability(v.availability)
  );
}

/**
 * Create a menu item. Validates the station mapping against the known
 * stations; throws UnknownStationError for an unknown station.
 */
export function createMenuItem(
  input: {
    id: string;
    name: string;
    description?: string;
    price: number;
    stationId: string;
    availability?: Partial<MenuAvailability> | readonly OrderType[];
  },
  stations: readonly { id: string }[],
): MenuItem {
  if (!(input.price > 0)) throw new Error(`Menu item price must be positive: ${input.price}`);
  // Throws UnknownStationError when the station is unknown.
  stationForMenuItem({ stationId: input.stationId }, stations);
  let availability: MenuAvailability;
  if (Array.isArray(input.availability)) {
    availability = availabilityFor(input.availability);
  } else {
    availability = availabilityFor(ORDER_TYPES);
    if (input.availability) {
      for (const t of ORDER_TYPES) {
        const flag = (input.availability as Partial<MenuAvailability>)[t];
        if (typeof flag === 'boolean') availability[t] = flag;
      }
    }
  }
  return {
    id: input.id,
    name: input.name,
    description: input.description ?? '',
    price: input.price,
    stationId: input.stationId,
    availability,
  };
}

/**
 * Station mapping lookup for a menu item: returns the station id the item
 * is cooked at. Throws UnknownStationError when mapped to an unknown station.
 */
export function stationIdForMenuItem(
  item: { stationId: string },
  stations: readonly { id: string }[],
): string {
  return stationForMenuItem(item, stations).id;
}

/** Whether a menu item can be ordered through the given order type. */
export function isAvailableFor(item: MenuItem, orderType: OrderType): boolean {
  if (!isOrderType(orderType)) throw new Error(`Unknown order type: ${String(orderType)}`);
  return item.availability[orderType];
}

// ---------------------------------------------------------------------------
// Persistence (data/menu.json).
// ---------------------------------------------------------------------------

export const MENU_FILE = 'menu.json';

export interface MenuFile {
  schemaVersion: number;
  kind: 'menu';
  items: MenuItem[];
}

export function loadMenu(dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR })): MenuItem[] {
  const file = readJson<MenuFile>(dir, MENU_FILE);
  if (file && Array.isArray(file.items)) return file.items;
  return [];
}

export function saveMenu(items: MenuItem[], dir?: string): MenuItem[] {
  const target = dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
  const toWrite: MenuFile = { schemaVersion: 1, kind: 'menu', items };
  writeJsonAtomic(target, MENU_FILE, toWrite);
  return items;
}

export function findMenuItem(items: readonly MenuItem[], id: string): MenuItem | undefined {
  return items.find((i) => i.id === id);
}

export type { StationRecord };
