// US0438: Multi-cuisine recipe scaling and station handoff.
// Scales a menu item's recipe by order portions x the item's cuisine factor
// (data/cuisine-factors.json) and computes the station handoff when a dish
// needs a second station (from the menu item's stations list).
//
// Recipes come from src/modules/recipes.ts (US0433) — never a copy.
// Menu items (cuisine, stations) come from data/menu.json (US0431).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recipeFor } from './recipes.ts';
import type { RecipeIngredient } from './recipes.ts';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(MODULE_DIR, '..', '..', 'data');

export const CUISINE_FACTORS_FILE = 'cuisine-factors.json';
export const MENU_FILE = 'menu.json';

export interface CuisineFactorsFile {
  factors: Record<string, number>;
}

export interface MenuItemLite {
  id: string;
  name?: string;
  cuisine?: string;
  stations?: string[];
  stationId?: string;
}

export interface ScaledIngredient extends RecipeIngredient {
  baseQty: number;
}

export interface ScaledRecipe {
  itemId: string;
  variantId: string;
  portions: number;
  cuisine: string;
  cuisineFactor: number;
  multiplier: number;
  ingredients: ScaledIngredient[];
}

export interface StationHandoff {
  fromStation: string;
  toStation: string;
  at: string;
}

export interface ScaledRecipeTask extends ScaledRecipe {
  taskId: string;
  station: string;
  createdAt: string;
}

function resolveDir(dir?: string): string {
  return dir ?? process.env.DATA_DIR ?? DEFAULT_DATA_DIR;
}

function readJsonFile<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

/** Load cuisine scaling factors from data/cuisine-factors.json. */
export function loadCuisineFactors(dir?: string): Record<string, number> {
  const file = readJsonFile<CuisineFactorsFile>(path.join(resolveDir(dir), CUISINE_FACTORS_FILE));
  if (!file || typeof file !== 'object' || !file.factors || typeof file.factors !== 'object') {
    throw new Error(`${CUISINE_FACTORS_FILE} is missing a "factors" map`);
  }
  return { ...file.factors };
}

/** Cuisine factor for a cuisine name; falls back to "default" then 1. */
export function cuisineFactor(cuisine: string | undefined, dir?: string): number {
  const factors = loadCuisineFactors(dir);
  const key = (cuisine ?? '').toLowerCase();
  const value = factors[key] ?? factors.default ?? 1;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid cuisine factor for "${cuisine}": ${String(value)}`);
  }
  return value;
}

/** Load menu items from data/menu.json (tolerates {items:[...]} or a bare array). */
export function loadMenuItems(dir?: string): MenuItemLite[] {
  const raw = readJsonFile<unknown>(path.join(resolveDir(dir), MENU_FILE));
  if (Array.isArray(raw)) return raw as MenuItemLite[];
  if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) {
    return (raw as { items: MenuItemLite[] }).items;
  }
  return [];
}

/** Find a menu item by id. */
export function menuItemFor(itemId: string, dir?: string): MenuItemLite | undefined {
  return loadMenuItems(dir).find((item) => item && item.id === itemId);
}

function roundQty(qty: number): number {
  return Math.round(qty * 10000) / 10000;
}

/**
 * Scale a recipe: base quantity (recipeFor) x portions x cuisine factor.
 * variantId falls back to the base recipe (recipes.ts behaviour).
 */
export function scaleRecipe(
  itemId: string,
  variantId: string | undefined,
  portions: number,
  dir?: string,
): ScaledRecipe {
  if (!Number.isFinite(portions) || portions <= 0) {
    throw new Error(`scaleRecipe requires a positive portions number, got ${String(portions)}`);
  }
  const base = recipeFor(itemId, variantId, dir);
  const item = menuItemFor(itemId, dir);
  const cuisine = item?.cuisine ?? 'default';
  const factor = cuisineFactor(cuisine, dir);
  const multiplier = roundQty(portions * factor);
  const ingredients: ScaledIngredient[] = base.map((ing) => ({
    ingredientId: ing.ingredientId,
    qty: roundQty(ing.qty * multiplier),
    unit: ing.unit,
    baseQty: ing.qty,
  }));
  return {
    itemId,
    variantId: variantId ?? 'base',
    portions,
    cuisine,
    cuisineFactor: factor,
    multiplier,
    ingredients,
  };
}

/**
 * Station handoff for a KOT line: when the menu item is prepared across more
 * than one station and the line is at the first station, the dish moves to the
 * next station. Returns null when no handoff is needed.
 */
export function stationHandoff(
  kotLine: { itemId: string; station: string },
  dir?: string,
  at: string = new Date().toISOString(),
): StationHandoff | null {
  const item = menuItemFor(kotLine.itemId, dir);
  const stations = item?.stations ?? (item?.stationId ? [item.stationId] : []);
  const index = stations.indexOf(kotLine.station);
  if (index >= 0 && index < stations.length - 1) {
    return { fromStation: stations[index], toStation: stations[index + 1], at };
  }
  return null;
}

/**
 * Create the scaled recipe task for the station a KOT line is assigned to
 * (step 4 of the card: scaled recipe released to the assigned station).
 */
export function createScaledTask(
  kotLine: { itemId: string; station: string; quantity?: number },
  dir?: string,
  at: string = new Date().toISOString(),
): ScaledRecipeTask {
  const portions = kotLine.quantity ?? 1;
  const scaled = scaleRecipe(kotLine.itemId, undefined, portions, dir);
  return {
    ...scaled,
    taskId: `TASK-${kotLine.itemId}-${at}`,
    station: kotLine.station,
    createdAt: at,
  };
}
