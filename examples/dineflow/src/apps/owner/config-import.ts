// US0407: Owner placeholder configuration import screen.
// Owner setup screen for entering placeholder outlet, GSTIN, FSSAI, table and
// staff configuration values (card US0407, epic MF040 / E1 Foundations).
//
// The screen logic is framework-free so it can be unit-tested with
// `node --test` and reused by the console app shell under
// apps/console/public/owner/ (plain HTML/JS, no React — board stack rule).
// Layout pattern adapted from the owner's earlier console
// (examples/oat-and-ember-bakes/apps/console/public/index.html + app.js
// settings view: card per section, badge warn for pending owner input,
// "Inputs the owners still need to give" list, reset button).
//
// All storage/validation/export work lives in src/services/placeholderConfig.ts;
// this module only collects the form values and drives that service.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
} from '../../lib/jsonStore.ts';
import {
  DEMO_TABLE_COUNT,
  exportPlaceholderConfig,
  loadPlaceholderConfig,
  resetPlaceholderConfig,
  savePlaceholderConfig,
  validatePlaceholderConfig,
  type PlaceholderConfigInput,
  type ValidationResult,
} from '../../services/placeholderConfig.ts';
import { STAFF_ROLES, TODO_OWNER } from '../../modules/roles.ts';

export interface ImportFormValues {
  outletName: string;
  outletCity: string;
  outletAddress: string;
  gstin: string;
  fssai: string;
  tables: Array<{ id: string; seats: number; area: string }>;
  staff: Array<{ name: string; role: string }>;
  takeawayCounter: boolean;
  deliveryRadiusKm: number;
}

export interface ImportScreenResult {
  ok: boolean;
  errors: string[];
  message: string;
}

/** Collect the values of the owner import form into a config input. */
export function collectFormValues(form: ImportFormValues): PlaceholderConfigInput {
  return {
    outlet: {
      name: form.outletName,
      city: form.outletCity,
      address: form.outletAddress,
      gstin: form.gstin,
      fssai: form.fssai,
    },
    tables: form.tables.map((t) => ({ id: t.id, seats: t.seats, area: t.area })),
    staff: form.staff.map((s) => ({ name: s.name, role: s.role })),
    takeawayCounter: form.takeawayCounter,
    deliveryRadiusKm: form.deliveryRadiusKm,
  };
}

/**
 * Step 1 + 2 + 3 of the card: accept the placeholder outlet and identifier
 * inputs, validate required table/staff counts, then store the configuration
 * in the JSON data file. Returns the validation errors when blocked (test
 * case: missing required outlet fields are blocked and nothing is saved).
 */
export function importPlaceholderConfig(
  form: ImportFormValues,
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
): ImportScreenResult {
  const input = collectFormValues(form);
  const check: ValidationResult = validatePlaceholderConfig(input);
  if (!check.ok) {
    return {
      ok: false,
      errors: check.errors,
      message: `Import blocked: ${check.errors.join('; ')}`,
    };
  }
  const saved = savePlaceholderConfig(input, dir);
  if (!saved.ok || !saved.config) {
    return { ok: false, errors: saved.errors, message: `Import blocked: ${saved.errors.join('; ')}` };
  }
  return {
    ok: true,
    errors: [],
    message: `Placeholder configuration saved: ${saved.config.tables.length} tables, ${saved.config.staff.length} staff.`,
  };
}

/** Step 4: export the stored configuration as placeholder-only values. */
export function exportPlaceholderValues(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
) {
  return exportPlaceholderConfig(dir);
}

/** Undo: clear the imported placeholder configuration, restore the default demo config. */
export function clearImportedConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
) {
  return resetPlaceholderConfig(dir);
}

/** Current stored configuration (for prefilling the form). */
export function currentConfig(
  dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR }),
) {
  return loadPlaceholderConfig(dir);
}

// ---------------------------------------------------------------------------
// Screen model for the plain HTML/JS owner app (apps/console/public/owner/).
// Mirrors the settings view of the earlier console: one card per section,
// a warn badge while GSTIN/FSSAI are placeholders, the list of owner inputs
// still needed, and a reset button for the undo step.
// ---------------------------------------------------------------------------

export interface OwnerScreenModel {
  title: string;
  sections: Array<{ id: string; heading: string }>;
  legalBadge: string;
  ownerInputsNeeded: string[];
  defaultTableCount: number;
  staffRoles: string[];
}

export function ownerScreenModel(): OwnerScreenModel {
  return {
    title: 'Owner setup — placeholder configuration',
    sections: [
      { id: 'outlet', heading: 'Outlet (placeholder details)' },
      { id: 'identifiers', heading: 'GSTIN / FSSAI (placeholders until the owner confirms)' },
      { id: 'tables', heading: 'Tables' },
      { id: 'staff', heading: 'Staff identifiers' },
      { id: 'export', heading: 'Export placeholder-only values' },
    ],
    legalBadge: 'placeholder — pending owner confirmation',
    ownerInputsNeeded: [
      `${TODO_OWNER}: placeholder outlet name`,
      `${TODO_OWNER}: placeholder GSTIN`,
      `${TODO_OWNER}: placeholder FSSAI licence number`,
      `${TODO_OWNER}: placeholder staff names and roles`,
    ],
    defaultTableCount: DEMO_TABLE_COUNT,
    staffRoles: [...STAFF_ROLES],
  };
}
