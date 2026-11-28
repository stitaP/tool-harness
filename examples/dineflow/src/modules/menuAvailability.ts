// US04312: Menu time-of-day availability and photo metadata (epic MF043 / E4).
// Extends menu.ts (US0431), menuOptions.ts (US0432) and recipes.ts (US0433);
// it never replaces them.
//
// Data file: data/menu-availability.json
//   { [itemId]: { windows: { days: ("mon"|...|"sun")[], from: "HH:MM", to: "HH:MM" }[],
//                 photo?: string /* path under apps/console/public/media/ */ } }
//
// Semantics:
//   - No entry for an item -> always available.
//   - An entry with an empty windows list -> always available.
//   - A window matches when the local day-of-week is in `days` and the local
//     time-of-day is within [from, to]. Windows that cross midnight
//     (from > to) match from `from` to 24:00 and 00:00 to `to`.
//   - isAvailable(itemId, at) -> boolean; availableNow(at) -> item ids.
//
// This module is the ONE writer of data/menu-availability.json: writes go
// through write-temp-then-rename (see src/lib/jsonStore.ts) and read-modify-
// write changes run inside a per-file in-process lock (a promise chain).

import { readFileSync, renameSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MENU_AVAILABILITY_FILE = 'menu-availability.json';

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayName = (typeof DAYS)[number];

export interface AvailabilityWindow {
  days: DayName[];
  from: string; // "HH:MM" 24h
  to: string; // "HH:MM" 24h
}

export interface MenuAvailabilityEntry {
  windows: AvailabilityWindow[];
  photo?: string; // path under apps/console/public/media/
}

export type MenuAvailabilityFile = Record<string, MenuAvailabilityEntry>;

const DAY_INDEX: Record<string, DayName> = {
  0: 'sun',
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
};

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDayName(value: unknown): value is DayName {
  return typeof value === 'string' && (DAYS as readonly string[]).includes(value);
}

export function isAvailabilityWindow(value: unknown): value is AvailabilityWindow {
  if (typeof value !== 'object' || value === null) return false;
  const w = value as Record<string, unknown>;
  return (
    Array.isArray(w.days) &&
    w.days.length > 0 &&
    w.days.every(isDayName) &&
    typeof w.from === 'string' &&
    HH_MM.test(w.from) &&
    typeof w.to === 'string' &&
    HH_MM.test(w.to)
  );
}

export function isMenuAvailabilityEntry(value: unknown): value is MenuAvailabilityEntry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  if (!Array.isArray(e.windows) || !e.windows.every(isAvailabilityWindow)) return false;
  if (e.photo !== undefined && typeof e.photo !== 'string') return false;
  return true;
}

export function isMenuAvailabilityFile(value: unknown): value is MenuAvailabilityFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(isMenuAvailabilityEntry);
}

function defaultDataDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..', '..', 'data');
}

export function availabilityPath(dataDir: string = defaultDataDir()): string {
  return join(dataDir, MENU_AVAILABILITY_FILE);
}

export function loadMenuAvailability(dataDir?: string): MenuAvailabilityFile {
  const file = availabilityPath(dataDir);
  if (!existsSync(file)) return {};
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  if (!isMenuAvailabilityFile(parsed)) {
    throw new Error(`invalid ${MENU_AVAILABILITY_FILE} schema`);
  }
  return parsed;
}

// Per-file in-process lock (promise chain) so two apps cannot lose an update.
const locks = new Map<string, Promise<unknown>>();

function withLock<T>(key: string, fn: () => T): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(
    key,
    next.catch(() => {}),
  );
  return next;
}

function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

export function saveMenuAvailability(
  data: MenuAvailabilityFile,
  dataDir?: string,
): MenuAvailabilityFile {
  if (!isMenuAvailabilityFile(data)) {
    throw new Error(`invalid ${MENU_AVAILABILITY_FILE} schema`);
  }
  writeJsonAtomic(availabilityPath(dataDir), data);
  return data;
}

/** Read-modify-write under the per-file lock. Returns the updated file. */
export async function updateMenuAvailability(
  mutate: (current: MenuAvailabilityFile) => MenuAvailabilityFile,
  dataDir?: string,
): Promise<MenuAvailabilityFile> {
  const file = availabilityPath(dataDir);
  return withLock(file, () => {
    const next = mutate(loadMenuAvailability(dataDir));
    return saveMenuAvailability(next, dataDir);
  });
}

/** Set (or replace) the availability entry for one menu item. */
export async function setMenuAvailabilityEntry(
  itemId: string,
  entry: MenuAvailabilityEntry,
  dataDir?: string,
): Promise<MenuAvailabilityFile> {
  if (!isMenuAvailabilityEntry(entry)) {
    throw new Error('invalid menu availability entry');
  }
  return updateMenuAvailability((current) => ({ ...current, [itemId]: entry }), dataDir);
}

/** Remove the availability entry for one menu item (back to always available). */
export async function removeMenuAvailabilityEntry(
  itemId: string,
  dataDir?: string,
): Promise<MenuAvailabilityFile> {
  return updateMenuAvailability((current) => {
    const next = { ...current };
    delete next[itemId];
    return next;
  }, dataDir);
}

function minutesOfDay(at: Date): number {
  return at.getHours() * 60 + at.getMinutes();
}

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Does one window match the given local date? */
export function windowMatches(window: AvailabilityWindow, at: Date): boolean {
  const day = DAY_INDEX[String(at.getDay())];
  if (!window.days.includes(day)) return false;
  const t = minutesOfDay(at);
  const from = parseHHMM(window.from);
  const to = parseHHMM(window.to);
  if (from === to) return true; // 24h window
  if (from < to) return t >= from && t <= to;
  // Crosses midnight: from..24:00 or 00:00..to
  return t >= from || t <= to;
}

/**
 * Is the menu item available at the given moment?
 * No entry (or an entry with no windows) means always available.
 */
export function isAvailable(
  itemId: string,
  at: Date,
  data: MenuAvailabilityFile = loadMenuAvailability(),
): boolean {
  const entry = data[itemId];
  if (!entry || entry.windows.length === 0) return true;
  return entry.windows.some((w) => windowMatches(w, at));
}

/** Ids of the menu items available at the given moment. */
export function availableNow(
  at: Date = new Date(),
  data: MenuAvailabilityFile = loadMenuAvailability(),
): string[] {
  return Object.keys(data).filter((itemId) => isAvailable(itemId, at, data));
}

/** Photo path for a menu item (under apps/console/public/media/), if any. */
export function photoFor(
  itemId: string,
  data: MenuAvailabilityFile = loadMenuAvailability(),
): string | undefined {
  return data[itemId]?.photo;
}

/** Resolve a photo path (under apps/console/public/media/) to a URL usable from the customer app. */
export function photoUrl(photo: string): string {
  const rel = photo.replace(/^\/?media\//, '');
  return `/media/${rel}`;
}
