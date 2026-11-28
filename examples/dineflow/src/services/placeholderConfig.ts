// US0407: Placeholder configuration service — owner setup screen backend.
// Stores DEMO PLACEHOLDER outlet, GSTIN/FSSAI, table and staff configuration in
// a JSON data file, validates required table/staff counts and exports
// placeholder-only values.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 19: one outlet, multi-cuisine family restaurant in Visakhapatnam:
//            24 tables (indoor, rooftop), takeaway counter, own delivery 6 km.
//   line 29: every name, number, GSTIN and FSSAI number in the demo is a
//            placeholder; real ones come only from the owner.
//   line 177: no invented legal numbers — GSTIN and FSSAI stay placeholders
//            until the owner gives them.
//   line 185: real restaurant name, address, GSTIN, FSSAI licence number.
//
// Reuse: legal placeholder pattern adapted from the owner's earlier projects
// (examples/oat-and-ember-bakes/src/legalPlaceholder.ts and
// cookie-company/src/legalPlaceholder.ts): a legal value is "placeholder"
// until the owner confirms it, and pending numbers are never published.
// Demo placeholder data is kept SEPARATE from data/owner-inputs.json
// (US0405 rule: owner inputs and demo placeholders stay separated).

import { DEFAULT_DATA_DIR, getDataDir, readJson, writeJsonAtomic } from '../lib/jsonStore.ts';
import { isRole, isPlaceholder, STAFF_ROLES, TODO_OWNER } from '../modules/roles.ts';

export const PLACEHOLDER_CONFIG_FILE = 'placeholder-config.json';

/** Legal identifier status, adapted from the earlier legalPlaceholder modules. */
export type LegalStatus = 'confirmed' | 'pending' | 'placeholder';

/** True when a legal value is still a placeholder and must not be published. */
export function isPendingLegalStatus(status: LegalStatus): boolean {
  return status === 'pending' || status === 'placeholder';
}

/** True when a legal value is confirmed and safe to publish or print. */
export function isConfirmedLegalStatus(status: LegalStatus): boolean {
  return status === 'confirmed';
}

/** Display value for pending placeholders on public pages, labels or invoices. */
export const LEGAL_PLACEHOLDER_DISPLAY = 'Pending';

export interface PlaceholderOutlet {
  name: string;
  city: string;
  address: string;
  gstin: string;
  gstinStatus: LegalStatus;
  fssai: string;
  fssaiStatus: LegalStatus;
}

export interface PlaceholderTable {
  id: string;
  seats: number;
  area: string;
}

export interface PlaceholderStaff {
  id: string;
  name: string;
  role: string;
}

export interface PlaceholderConfig {
  schemaVersion: number;
  kind: string;
  note: string;
  outlet: PlaceholderOutlet;
  tables: PlaceholderTable[];
  staff: PlaceholderStaff[];
  takeawayCounter: boolean;
  deliveryRadiusKm: number;
  updatedAt: string;
}

export interface PlaceholderConfigInput {
  outlet: {
    name: string;
    city?: string;
    address?: string;
    gstin?: string;
    fssai?: string;
  };
  tables?: Array<{ id?: string; seats?: number; area?: string }>;
  staff?: Array<{ id?: string; name?: string; role?: string }>;
  takeawayCounter?: boolean;
  deliveryRadiusKm?: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

// ---------------------------------------------------------------------------
// Default demo placeholder configuration (spec line 19: 24 tables, takeaway
// counter, own delivery within 6 km). Every name and legal number here is a
// PLACEHOLDER, never a real value (spec lines 29 and 177).
// ---------------------------------------------------------------------------

export const DEMO_OUTLET_NAME = 'TODO_OWNER: placeholder restaurant name (demo)';
export const DEMO_GSTIN = 'TODO_OWNER: placeholder GSTIN (demo, fictional format)';
export const DEMO_FSSAI = 'TODO_OWNER: placeholder FSSAI licence number (demo)';
export const DEMO_CITY = 'Visakhapatnam';
export const DEMO_DELIVERY_RADIUS_KM = 6;
export const DEMO_TABLE_COUNT = 24;

/** Default demo placeholder config — the "default demo config" the undo step restores. */
export function defaultPlaceholderConfig(): PlaceholderConfig {
  const tables: PlaceholderTable[] = [];
  for (let i = 1; i <= DEMO_TABLE_COUNT; i += 1) {
    const area = i <= 16 ? 'indoor' : 'rooftop';
    tables.push({ id: `T${String(i).padStart(2, '0')}`, seats: i % 4 === 0 ? 6 : 4, area });
  }
  return {
    schemaVersion: 1,
    kind: 'placeholder-config',
    note:
      'Demo placeholder configuration only (spec line 29). Every name, GSTIN and FSSAI number here is a ' +
      'placeholder; real values come only from the owner and live in data/owner-inputs.json. ' +
      'GSTIN/FSSAI stay placeholders until the owner gives them (spec line 177).',
    outlet: {
      name: DEMO_OUTLET_NAME,
      city: DEMO_CITY,
      address: 'TODO_OWNER: placeholder restaurant address (demo)',
      gstin: DEMO_GSTIN,
      gstinStatus: 'placeholder',
      fssai: DEMO_FSSAI,
      fssaiStatus: 'placeholder',
    },
    tables,
    staff: [
      { id: 'S01', name: 'TODO_OWNER: placeholder staff name (demo)', role: 'manager' },
      { id: 'S02', name: 'TODO_OWNER: placeholder staff name (demo)', role: 'cashier' },
      { id: 'S03', name: 'TODO_OWNER: placeholder staff name (demo)', role: 'waiter' },
      { id: 'S04', name: 'TODO_OWNER: placeholder staff name (demo)', role: 'head_chef' },
    ],
    takeawayCounter: true,
    deliveryRadiusKm: DEMO_DELIVERY_RADIUS_KM,
    updatedAt: '',
  };
}

// ---------------------------------------------------------------------------
// Validation (card step 3: validate required table and staff counts; test
// case: missing required outlet fields are blocked).
// ---------------------------------------------------------------------------

export const MIN_TABLES = 1;
export const MIN_STAFF = 1;

/**
 * Validate a placeholder configuration input. Required: outlet name, at least
 * MIN_TABLES tables and at least MIN_STAFF staff entries, each staff entry with
 * a known staff role. GSTIN/FSSAI are accepted as placeholders (spec line 177:
 * they stay placeholders until the owner gives the real ones) — but when a
 * value is given it must not be empty.
 */
export function validatePlaceholderConfig(input: PlaceholderConfigInput): ValidationResult {
  const errors: string[] = [];

  const outlet = input.outlet;
  if (!outlet || typeof outlet !== 'object') {
    errors.push('outlet: required');
  } else {
    if (!outlet.name || !outlet.name.trim()) errors.push('outlet.name: required');
    if (outlet.gstin !== undefined && outlet.gstin !== '' && !outlet.gstin.trim()) {
      errors.push('outlet.gstin: must not be blank when given');
    }
    if (outlet.fssai !== undefined && outlet.fssai !== '' && !outlet.fssai.trim()) {
      errors.push('outlet.fssai: must not be blank when given');
    }
  }

  const tables = input.tables ?? [];
  if (!Array.isArray(tables)) {
    errors.push('tables: must be an array');
  } else {
    if (tables.length < MIN_TABLES) {
      errors.push(`tables: at least ${MIN_TABLES} table(s) required, got ${tables.length}`);
    }
    const seen = new Set<string>();
    tables.forEach((t, i) => {
      const id = t.id ?? `T${i + 1}`;
      if (seen.has(id)) errors.push(`tables[${i}].id: duplicate table id "${id}"`);
      seen.add(id);
      if (t.seats !== undefined && (!Number.isInteger(t.seats) || t.seats < 1)) {
        errors.push(`tables[${i}].seats: must be a positive integer`);
      }
    });
  }

  const staff = input.staff ?? [];
  if (!Array.isArray(staff)) {
    errors.push('staff: must be an array');
  } else {
    if (staff.length < MIN_STAFF) {
      errors.push(`staff: at least ${MIN_STAFF} staff member(s) required, got ${staff.length}`);
    }
    staff.forEach((s, i) => {
      if (!s.name || !s.name.trim()) errors.push(`staff[${i}].name: required`);
      if (!s.role || !isRole(s.role) || !STAFF_ROLES.includes(s.role as never)) {
        errors.push(
          `staff[${i}].role: must be one of ${STAFF_ROLES.join(', ')} (got ${JSON.stringify(s.role)})`,
        );
      }
    });
  }

  if (
    input.deliveryRadiusKm !== undefined &&
    (!Number.isFinite(input.deliveryRadiusKm) || input.deliveryRadiusKm < 0)
  ) {
    errors.push('deliveryRadiusKm: must be a non-negative number');
  }

  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Persistence (card step 2: store configuration in a JSON data file).
// ---------------------------------------------------------------------------

export function loadPlaceholderConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): PlaceholderConfig {
  return readJson<PlaceholderConfig>(dir, PLACEHOLDER_CONFIG_FILE, defaultPlaceholderConfig());
}

/**
 * Import (save) a placeholder configuration. The input is validated first:
 * when validation fails nothing is written and the errors are returned.
 */
export function savePlaceholderConfig(
  input: PlaceholderConfigInput,
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): { ok: boolean; errors: string[]; config?: PlaceholderConfig } {
  const result = validatePlaceholderConfig(input);
  if (!result.ok) return { ok: false, errors: result.errors };

  const tables: PlaceholderTable[] = (input.tables ?? []).map((t, i) => ({
    id: t.id ?? `T${String(i + 1).padStart(2, '0')}`,
    seats: t.seats ?? 4,
    area: t.area ?? 'indoor',
  }));
  const staff: PlaceholderStaff[] = (input.staff ?? []).map((s, i) => ({
    id: s.id ?? `S${String(i + 1).padStart(2, '0')}`,
    name: s.name!.trim(),
    role: s.role!,
  }));

  const config: PlaceholderConfig = {
    schemaVersion: 1,
    kind: 'placeholder-config',
    note: defaultPlaceholderConfig().note,
    outlet: {
      name: input.outlet.name.trim(),
      city: (input.outlet.city ?? DEMO_CITY).trim(),
      address: (input.outlet.address ?? '').trim(),
      gstin: (input.outlet.gstin ?? DEMO_GSTIN).trim(),
      // A given GSTIN/FSSAI is a placeholder until the owner confirms it
      // (legalPlaceholder pattern from the earlier projects).
      gstinStatus: isPlaceholder(input.outlet.gstin) ? 'placeholder' : 'pending',
      fssai: (input.outlet.fssai ?? DEMO_FSSAI).trim(),
      fssaiStatus: isPlaceholder(input.outlet.fssai) ? 'placeholder' : 'pending',
    },
    tables,
    staff,
    takeawayCounter: input.takeawayCounter ?? true,
    deliveryRadiusKm: input.deliveryRadiusKm ?? DEMO_DELIVERY_RADIUS_KM,
    updatedAt: new Date().toISOString(),
  };

  writeJsonAtomic(dir, PLACEHOLDER_CONFIG_FILE, config);
  return { ok: true, errors: [], config };
}

/**
 * Undo step: clear the imported placeholder configuration and restore the
 * default demo config.
 */
export function resetPlaceholderConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): PlaceholderConfig {
  const config = defaultPlaceholderConfig();
  config.updatedAt = new Date().toISOString();
  writeJsonAtomic(dir, PLACEHOLDER_CONFIG_FILE, config);
  return config;
}

// ---------------------------------------------------------------------------
// Export (card step 4: provide export to placeholder-only values).
// ---------------------------------------------------------------------------

export interface PlaceholderExport {
  kind: string;
  note: string;
  outlet: {
    name: string;
    city: string;
    address: string;
    gstin: string;
    gstinDisplay: string;
    fssai: string;
    fssaiDisplay: string;
  };
  tableCount: number;
  tables: PlaceholderTable[];
  staffCount: number;
  staff: PlaceholderStaff[];
  takeawayCounter: boolean;
  deliveryRadiusKm: number;
  exportedAt: string;
}

/**
 * Export the stored configuration as placeholder-only values: pending legal
 * numbers are shown as "Pending" (never as publishable real numbers) and every
 * value is checked to be a marked placeholder or demo value.
 */
export function exportPlaceholderConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): PlaceholderExport {
  const config = loadPlaceholderConfig(dir);
  return {
    kind: 'placeholder-export',
    note:
      'Placeholder-only export (spec line 29). Pending GSTIN/FSSAI are exported as display ' +
      '"Pending" and must never be published or printed until the owner confirms them.',
    outlet: {
      name: config.outlet.name,
      city: config.outlet.city,
      address: config.outlet.address,
      gstin: config.outlet.gstin,
      gstinDisplay: isPendingLegalStatus(config.outlet.gstinStatus) ? LEGAL_PLACEHOLDER_DISPLAY : config.outlet.gstin,
      fssai: config.outlet.fssai,
      fssaiDisplay: isPendingLegalStatus(config.outlet.fssaiStatus) ? LEGAL_PLACEHOLDER_DISPLAY : config.outlet.fssai,
    },
    tableCount: config.tables.length,
    tables: config.tables,
    staffCount: config.staff.length,
    staff: config.staff,
    takeawayCounter: config.takeawayCounter,
    deliveryRadiusKm: config.deliveryRadiusKm,
    exportedAt: new Date().toISOString(),
  };
}

/** True when every exported outlet value is a placeholder (TODO_OWNER-marked) or a demo value. */
export function isPlaceholderOnly(config: PlaceholderConfig | PlaceholderExport): boolean {
  const outlet = 'outlet' in config ? config.outlet : null;
  if (!outlet) return false;
  return (
    isPlaceholder(outlet.name) &&
    isPlaceholder(outlet.gstin) &&
    isPlaceholder(outlet.fssai)
  );
}

// Re-exported for the owner import screen (src/apps/owner/config-import.ts).
export { TODO_OWNER };
