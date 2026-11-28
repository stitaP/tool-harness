// US0429: Staff skills and shift list (epic MF042 "Kitchen allotment and operations").
// Reuses station ids from src/server/kitchen/stations.ts (US0428) and the
// Cook/KitchenShift types from src/modules/kitchen.ts (US0421).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stationById, loadStationConfig } from '../server/kitchen/stations.ts';
import type { CookRole } from './kitchen.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const STAFF_FILE = join(HERE, '..', '..', 'data', 'staff.json');

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export type DayName = (typeof DAY_NAMES)[number];

export const SHIFT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface StaffShift {
  day: DayName;
  start: string; // "HH:MM" 24h
  end: string;   // "HH:MM" 24h; may be <= start when the shift crosses midnight
}

export interface StaffMember {
  id: string;
  name: string;
  role: CookRole; // "cook" | "head_chef"
  skills: string[]; // station ids from the kitchen stations module
  shifts: StaffShift[];
}

export interface StaffState {
  staff: StaffMember[];
}

export class StaffValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaffValidationError';
  }
}

export function isDayName(value: unknown): value is DayName {
  return typeof value === 'string' && (DAY_NAMES as readonly string[]).includes(value);
}

export function isShiftTime(value: unknown): value is string {
  return typeof value === 'string' && SHIFT_TIME_RE.test(value);
}

export function isStaffShift(value: unknown): value is StaffShift {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return isDayName(s.day) && isShiftTime(s.start) && isShiftTime(s.end);
}

export function isStaffMember(value: unknown): value is StaffMember {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' && m.id.length > 0 &&
    typeof m.name === 'string' &&
    (m.role === 'cook' || m.role === 'head_chef') &&
    Array.isArray(m.skills) && m.skills.every((s) => typeof s === 'string') &&
    Array.isArray(m.shifts) && m.shifts.every(isStaffShift)
  );
}

export function isStaffState(value: unknown): value is StaffState {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return Array.isArray(s.staff) && s.staff.every(isStaffMember);
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Day index (0=Sun..6=Sat) for a Date in local time. */
function dayIndex(at: Date): number {
  return at.getDay();
}

/**
 * True when `at` falls inside one of the staff member's shifts.
 * Shifts whose end <= start cross midnight (e.g. Fri 20:00-02:00 covers Sat 01:00).
 */
export function isOnShift(member: StaffMember, at: Date): boolean {
  const day = DAY_NAMES[dayIndex(at)];
  const minutes = at.getHours() * 60 + at.getMinutes();
  for (const shift of member.shifts) {
    const start = toMinutes(shift.start);
    const end = toMinutes(shift.end);
    if (shift.day === day) {
      if (end > start) {
        if (minutes >= start && minutes < end) return true;
      } else if (end === start) {
        // 24h shift
        return true;
      } else if (minutes >= start) {
        return true; // evening part of a midnight-crossing shift
      }
    } else if (end < start) {
      // shift started the previous day and spills into `day`
      const prev = DAY_NAMES[(dayIndex(at) + 6) % 7];
      if (shift.day === prev && minutes < end) return true;
    }
  }
  return false;
}

export function loadStaff(file: string = STAFF_FILE): StaffState {
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  if (!isStaffState(parsed)) {
    throw new StaffValidationError('staff.json does not match the staff schema');
  }
  return parsed;
}

/** Validate skills against the kitchen stations module; unknown ids are rejected. */
export function validateSkills(skills: string[]): string[] {
  const stations = loadStationConfig();
  const unknown = skills.filter((id) => stationById(stations, id) === undefined);
  if (unknown.length > 0) {
    throw new StaffValidationError(`unknown station id(s) in skills: ${unknown.join(', ')}`);
  }
  return skills;
}

export function saveStaff(state: StaffState, file: string = STAFF_FILE): void {
  for (const member of state.staff) {
    validateSkills(member.skills);
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

/**
 * Cooks (role "cook") who are on shift at `at` and have `stationId` among their skills.
 * Used by the allotment and queue modules.
 */
  export function cooksAvailable(state: StaffState, stationId: string, at: Date): StaffMember[] {
    if (stationById(loadStationConfig(), stationId) === undefined) {
      throw new StaffValidationError(`unknown station id: ${stationId}`);
    }
  return state.staff.filter(
    (m) => m.role === 'cook' && m.skills.includes(stationId) && isOnShift(m, at),
  );
}

export function staffById(state: StaffState, staffId: string): StaffMember | undefined {
  return state.staff.find((m) => m.id === staffId);
}
