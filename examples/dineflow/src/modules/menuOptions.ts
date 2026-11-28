// US0432: Menu item variants and add-ons (epic MF043 / E4).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 25: menu of about 80 items with variants (half/full), add-ons and
//            recipes; prices in INR with GST at 5%.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/menu.ts (US0431): MenuItem, loadMenu — the base price of an
//     item without a selected variant comes from the menu module.
//
// DECIDED (goldfish review 2026-11-27):
//   - Base items stay in src/modules/menu.ts; options live in
//     data/menu-options.json: {"variants": Variant[], "addons": AddOn[]}.
//   - linePrice uses the variant price, or the menu base price when
//     variantId is null, plus the selected add-on prices; unknown ids throw.
//
// Owner inputs (never invented; TODO_OWNER placeholder until supplied):
//   - real variant choices/prices (half/full) and add-on names/prices —
//     asked on ticket US0432. data/menu-options.json ships with placeholder
//     options only.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import { loadMenu } from './menu.ts';
import type { MenuItem } from './menu.ts';

// ---------------------------------------------------------------------------
// Schema.
// ---------------------------------------------------------------------------

/** A variant of a menu item, e.g. half or full, with its own full price. */
export interface Variant {
  id: string;
  /** Menu item id this variant belongs to. */
  itemId: string;
  /** Variant name, e.g. "half" or "full". */
  name: string;
  /** Full price of this variant in INR (GST 5% added at billing, not here). */
  priceInr: number;
  available: boolean;
}

/**
 * An add-on that can be attached to one or more menu items. Add-ons are
 * always optional: the customer may select any subset, up to maxPerItem
 * per item on a line.
 */
export interface AddOn {
  id: string;
  name: string;
  /** Price added to the line in INR when selected. */
  priceInr: number;
  /** Menu item ids this add-on applies to. */
  appliesTo: string[];
  /** Maximum number of this add-on selectable per menu item on one line. */
  maxPerItem: number;
}

export function isVariant(value: unknown): value is Variant {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.itemId === 'string' &&
    typeof v.name === 'string' &&
    typeof v.priceInr === 'number' &&
    typeof v.available === 'boolean'
  );
}

export function isAddOn(value: unknown): value is AddOn {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    typeof a.name === 'string' &&
    typeof a.priceInr === 'number' &&
    Array.isArray(a.appliesTo) &&
    a.appliesTo.every((x) => typeof x === 'string') &&
    typeof a.maxPerItem === 'number'
  );
}

// ---------------------------------------------------------------------------
// Persistence (data/menu-options.json).
// ---------------------------------------------------------------------------

export const MENU_OPTIONS_FILE = 'menu-options.json';

export interface MenuOptionsFile {
  schemaVersion: number;
  kind: 'menu-options';
  variants: Variant[];
  addons: AddOn[];
}

// Per-file in-process lock (promise chain) so read-modify-write from two
// apps cannot lose an update (board rule for data/*.json files).
let menuOptionsLock: Promise<unknown> = Promise.resolve();

function withMenuOptionsLock<T>(fn: () => T): Promise<T> {
  const run = menuOptionsLock.then(fn, fn);
  menuOptionsLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function dataDir(dir?: string): string {
  return dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}

export function loadMenuOptions(dir?: string): MenuOptionsFile {
  const file = readJson<MenuOptionsFile | null>(dataDir(dir), MENU_OPTIONS_FILE, null);
  if (file && Array.isArray(file.variants) && Array.isArray(file.addons)) {
    return { schemaVersion: 1, kind: 'menu-options', variants: file.variants, addons: file.addons };
  }
  return { schemaVersion: 1, kind: 'menu-options', variants: [], addons: [] };
}

export function saveMenuOptions(options: { variants: Variant[]; addons: AddOn[] }, dir?: string): MenuOptionsFile {
  const toWrite: MenuOptionsFile = { schemaVersion: 1, kind: 'menu-options', ...options };
  writeJsonAtomic(dataDir(dir), MENU_OPTIONS_FILE, toWrite);
  return toWrite;
}

/** Read-modify-write of data/menu-options.json inside the per-file lock. */
export function updateMenuOptions(
  mutator: (current: MenuOptionsFile) => { variants: Variant[]; addons: AddOn[] },
  dir?: string,
): Promise<MenuOptionsFile> {
  return withMenuOptionsLock(() => {
    const next = saveMenuOptions(mutator(loadMenuOptions(dir)), dir);
    return next;
  });
}

// ---------------------------------------------------------------------------
// Lookups.
// ---------------------------------------------------------------------------

/** All variants defined for a menu item (empty array when it has none). */
export function variantsFor(itemId: string, dir?: string): Variant[] {
  return loadMenuOptions(dir).variants.filter((v) => v.itemId === itemId);
}

/** Look up one variant of a menu item by variant name. Throws when unknown. */
export function variantFor(itemId: string, variantName: string, dir?: string): Variant {
  const found = variantsFor(itemId, dir).find((v) => v.name === variantName);
  if (!found) throw new Error(`Unknown variant "${variantName}" for menu item "${itemId}"`);
  return found;
}

/** All add-ons that apply to a menu item (empty array when none apply). */
export function addonsFor(itemId: string, dir?: string): AddOn[] {
  return loadMenuOptions(dir).addons.filter((a) => a.appliesTo.includes(itemId));
}

/** Look up one add-on by id. Throws when unknown. */
export function addonById(addonId: string, dir?: string): AddOn {
  const found = loadMenuOptions(dir).addons.find((a) => a.id === addonId);
  if (!found) throw new Error(`Unknown add-on: ${addonId}`);
  return found;
}

// ---------------------------------------------------------------------------
// Pricing.
// ---------------------------------------------------------------------------

/**
 * Price of one order line in INR: the selected variant's price, or the menu
 * item's base price when variantId is null, plus the price of every selected
 * add-on. Unknown item, variant or add-on ids throw; an add-on that does not
 * apply to the item throws.
 */
export function linePrice(
  itemId: string,
  variantId: string | null,
  addonIds: string[],
  dir?: string,
  items: readonly MenuItem[] = loadMenu(dir),
): number {
  const item = items.find((i) => i.id === itemId);
  if (!item) throw new Error(`Unknown menu item: ${itemId}`);

  let total: number;
  if (variantId === null) {
    total = item.price;
  } else {
    const variant = loadMenuOptions(dir).variants.find((v) => v.id === variantId);
    if (!variant) throw new Error(`Unknown variant id: ${variantId}`);
    if (variant.itemId !== itemId) {
      throw new Error(`Variant ${variantId} does not belong to menu item ${itemId}`);
    }
    total = variant.priceInr;
  }

  for (const addonId of addonIds) {
    const addon = addonById(addonId, dir);
    if (!addon.appliesTo.includes(itemId)) {
      throw new Error(`Add-on ${addonId} does not apply to menu item ${itemId}`);
    }
    total += addon.priceInr;
  }
  return total;
}
