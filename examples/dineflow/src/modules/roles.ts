// US0405: Shared role definitions and owner-input schema for the role-based
// installable apps (cashier, waiter, kitchen, customer, rider, stock).
// Role pattern adapted from the owner's earlier project
// (examples/oat-and-ember-bakes/apps/console/auth.mjs ROLES: label + app per role,
// first account = owner, owner approval for staff accounts).
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 29: every name, number, GSTIN and FSSAI number in the demo is a
//            placeholder; real ones come only from the owner.
//   line 35: owner/manager web dashboard covers sales, tables, kitchen load,
//            stock alerts, staff, menu, reports, day close, settings, accounts.
//   line 187: real staff list with skills and shifts comes from the owner.

import { DEFAULT_DATA_DIR, getDataDir, readJson } from '../lib/jsonStore.ts';

export type RoleKey =
  | 'owner'
  | 'manager'
  | 'cashier'
  | 'waiter'
  | 'head_chef'
  | 'cook'
  | 'store_keeper'
  | 'rider'
  | 'customer';

export interface RoleDef {
  key: RoleKey;
  label: string;
  /** Installable app screen folder under apps/console/public/<app>/ */
  app: string;
  /** true = staff account (login + owner approval); false = public, no login */
  staff: boolean;
  description: string;
}

export const ROLES: Record<RoleKey, RoleDef> = {
  owner: {
    key: 'owner',
    label: 'Owner',
    app: 'console',
    staff: true,
    description:
      'Web dashboard (desktop): live sales, table status, kitchen load per cook, wait-time accuracy, stock alerts, staff, menu and prices, reports, day close, settings, accounts and roles (spec line 35).',
  },
  manager: {
    key: 'manager',
    label: 'Manager',
    app: 'console',
    staff: true,
    description: 'Same web dashboard as the owner, for the on-duty manager.',
  },
  cashier: {
    key: 'cashier',
    label: 'Cashier',
    app: 'cashier',
    staff: true,
    description: 'Cashier app: take orders, take payments (cash/UPI/card/wallet), print bills.',
  },
  waiter: {
    key: 'waiter',
    label: 'Waiter',
    app: 'waiter',
    staff: true,
    description: 'Waiter app: table orders, serve status, call for bill.',
  },
  head_chef: {
    key: 'head_chef',
    label: 'Head chef',
    app: 'kitchen',
    staff: true,
    description: 'Kitchen app: full kitchen load, assign dishes to cooks, menu availability.',
  },
  cook: {
    key: 'cook',
    label: 'Cook',
    app: 'kitchen',
    staff: true,
    description: 'Kitchen app: own assigned dishes only, mark prepared.',
  },
  store_keeper: {
    key: 'store_keeper',
    label: 'Store keeper',
    app: 'stock',
    staff: true,
    description: 'Stock app: ingredient stock, low-stock alerts, receive purchases.',
  },
  rider: {
    key: 'rider',
    label: 'Rider',
    app: 'rider',
    staff: true,
    description: 'Rider app: assigned deliveries, delivery codes, mark delivered/failed.',
  },
  customer: {
    key: 'customer',
    label: 'Customer',
    app: 'customer',
    staff: false,
    description: 'Public customer app: menu, order, pay, live order status. No staff login.',
  },
};

export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];

/** Roles that need a staff account (login + owner approval). */
export const STAFF_ROLES = ROLE_KEYS.filter((k) => ROLES[k].staff);

/** Public roles that never log in (the customer side of the console). */
export const CUSTOMER_ROLES = ROLE_KEYS.filter((k) => !ROLES[k].staff);

export function isRole(value: unknown): value is RoleKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLES, value);
}

/** Installable app key for a role, e.g. appForRole('cashier') === 'cashier'. */
export function appForRole(role: RoleKey): string {
  const def = ROLES[role];
  if (!def) throw new Error(`unknown role: ${String(role)}`);
  return def.app;
}

/** App screen path served by apps/console/server.mjs, e.g. apps/console/public/cashier/. */
export function appPathForRole(role: RoleKey): string {
  return `apps/console/public/${appForRole(role)}/`;
}

/**
 * Which installable apps a role may open. Owner and manager may open every app
 * (the dashboard covers everything, spec line 35); a customer may only open the
 * public customer app; other staff only their own app.
 */
export function canAccessApp(role: RoleKey, app: string): boolean {
  if (role === 'owner' || role === 'manager') return true;
  if (role === 'customer') return app === ROLES.customer.app;
  return app === ROLES[role].app;
}

// ---------------------------------------------------------------------------
// Owner input schema (step 2 of the card). Real values come ONLY from the
// owner; until then every field holds a clearly marked TODO_OWNER placeholder.
// Demo placeholder data (spec line 29) is kept separately and must never be
// mixed into data/owner-inputs.json.
// ---------------------------------------------------------------------------

export const TODO_OWNER = 'TODO_OWNER';

export const OWNER_INPUTS_FILE = 'owner-inputs.json';

export interface OwnerContactInput {
  phone: string;
  email: string;
  address: string;
}

export interface OwnerRestaurantInput {
  name: string;
  ownerName: string;
  contact: OwnerContactInput;
  gstin: string;
  fssai: string;
}

export interface StaffInput {
  name: string;
  /** One of the STAFF_ROLES keys; validated with isRole. */
  role: string;
  shift: string;
  phone: string;
}

export interface OwnerInputs {
  schemaVersion: number;
  kind: string;
  note: string;
  restaurant: OwnerRestaurantInput;
  staff: StaffInput[];
  demoPlaceholders: { note: string };
}

/** True when a value is a clearly marked owner placeholder, not a real value. */
export function isPlaceholder(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(`${TODO_OWNER}:`);
}

/** Load data/owner-inputs.json through the shared JSON store. */
export function loadOwnerInputs(dir: string = getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR })): OwnerInputs {
  return readJson<OwnerInputs>(dir, OWNER_INPUTS_FILE, {
    schemaVersion: 1,
    kind: 'owner-inputs',
    note: 'missing',
    restaurant: { name: '', ownerName: '', contact: { phone: '', email: '', address: '' }, gstin: '', fssai: '' },
    staff: [],
    demoPlaceholders: { note: '' },
  });
}

/**
 * Report which owner inputs are still placeholders (i.e. still needed from the
 * owner). Returns a list of dotted field paths; empty means everything is filled.
 */
export function validateOwnerInputs(inputs: OwnerInputs): string[] {
  const missing: string[] = [];
  const walk = (prefix: string, value: unknown): void => {
    if (typeof value === 'string') {
      if (isPlaceholder(value) || value === '') missing.push(prefix);
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(`${prefix}[${i}]`, item));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(prefix ? `${prefix}.${k}` : k, v);
    }
  };
  walk('restaurant', inputs.restaurant);
  walk('staff', inputs.staff);
  return missing;
}
