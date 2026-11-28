// US0433: Recipes linked to menu items with ingredient quantities (epic MF043 / E4).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence
// under data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 103: "Recipe per item (ingredient quantities), so every sale deducts stock."
//   line 162: "B --> S[Stock: recipe deduction]" — billing drives stock deduction.
//
// Reuse (owner's rule — import, do not rewrite):
//   - src/modules/menu.ts (US0431): menu item ids the recipes link to.
//   - src/modules/menuOptions.ts (US0432): variant ids ("base" key = no variant).
//   - src/modules/stock.ts (US0433): deductForSale consumes recipeFor output.
//
// DECIDED (goldfish review, 2026-11-27):
//   - data/recipes.json:
//     { [itemId]: { [variantId | "base"]: { ingredientId, qty, unit }[] } }
//   - exports loadRecipes(dir?), recipeFor(itemId, variantId?).
//
// Owner inputs (never invented; TODO_OWNER placeholder until supplied):
//   - real recipe ingredient names and quantities for each menu item —
//     asked on ticket US0433. data/recipes.json ships with placeholder
//     recipes only.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';

// ---------------------------------------------------------------------------
// Schema.
// ---------------------------------------------------------------------------

export type IngredientUnit = 'g' | 'ml' | 'pc';

export const INGREDIENT_UNITS: IngredientUnit[] = ['g', 'ml', 'pc'];

export function isIngredientUnit(value: unknown): value is IngredientUnit {
  return typeof value === 'string' && (INGREDIENT_UNITS as string[]).includes(value);
}

export interface RecipeIngredient {
  ingredientId: string;
  qty: number;
  unit: IngredientUnit;
}

export function isRecipeIngredient(value: unknown): value is RecipeIngredient {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.ingredientId === 'string' &&
    typeof v.qty === 'number' &&
    Number.isFinite(v.qty) &&
    v.qty > 0 &&
    isIngredientUnit(v.unit)
  );
}

/** "base" is the key for the recipe of the item without a selected variant. */
export const BASE_RECIPE_KEY = 'base';

/** recipes.json shape: { [itemId]: { [variantId | "base"]: RecipeIngredient[] } } */
export type RecipesFile = Record<string, Record<string, RecipeIngredient[]>>;

export function isRecipesFile(value: unknown): value is RecipesFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const [itemId, variants] of Object.entries(value as Record<string, unknown>)) {
    if (typeof variants !== 'object' || variants === null || Array.isArray(variants)) return false;
    for (const ings of Object.values(variants as Record<string, unknown>)) {
      if (!Array.isArray(ings) || !ings.every(isRecipeIngredient)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Persistence (data/recipes.json).
// ---------------------------------------------------------------------------

export const RECIPES_FILE = 'recipes.json';

function dataDir(dir?: string): string {
  return dir ?? getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}

export function loadRecipes(dir?: string): RecipesFile {
  const file = readJson<RecipesFile | null>(dataDir(dir), RECIPES_FILE, null);
  if (file && isRecipesFile(file)) return file;
  return {};
}

export function saveRecipes(recipes: RecipesFile, dir?: string): RecipesFile {
  writeJsonAtomic(dataDir(dir), RECIPES_FILE, recipes);
  return recipes;
}

// Per-file in-process lock (promise chain) so async read-modify-write from two
// apps cannot lose an update (board rule for data/*.json files).
let recipesLock: Promise<unknown> = Promise.resolve();

function withRecipesLock<T>(fn: () => T): Promise<T> {
  const run = recipesLock.then(fn, fn);
  recipesLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Read-modify-write of data/recipes.json inside the per-file lock. */
export function updateRecipes(
  mutator: (current: RecipesFile) => RecipesFile,
  dir?: string,
): Promise<RecipesFile> {
  return withRecipesLock(() => saveRecipes(mutator(loadRecipes(dir)), dir));
}

// ---------------------------------------------------------------------------
// Lookups.
// ---------------------------------------------------------------------------

/**
 * Recipe for a menu item. variantId selects the variant recipe; omit it (or
 * pass undefined) for the "base" recipe. Throws when the item has no recipe
 * for the requested variant/base.
 */
export function recipeFor(itemId: string, variantId?: string, dir?: string): RecipeIngredient[] {
  const recipes = loadRecipes(dir);
  const byVariant = recipes[itemId];
  if (!byVariant) throw new Error(`No recipe defined for menu item "${itemId}"`);
  const key = variantId ?? BASE_RECIPE_KEY;
  // An unknown variant falls back to the base recipe.
  const ingredients = byVariant[key] ?? byVariant[BASE_RECIPE_KEY];
  if (!ingredients) {
    throw new Error(`No recipe for menu item "${itemId}" with variant "${key}"`);
  }
  return ingredients.map((ing) => ({ ...ing }));
}

/** Whether a recipe exists for the item (any variant key). */
export function hasRecipe(itemId: string, dir?: string): boolean {
  return Boolean(loadRecipes(dir)[itemId]);
}

/**
 * Create/replace the recipe for a menu item (and optional variant).
 * Validates every ingredient line; unknown units throw.
 */
export function setRecipe(
  itemId: string,
  ingredients: RecipeIngredient[],
  variantId?: string,
  dir?: string,
): RecipeIngredient[] {
  if (typeof itemId !== 'string' || itemId.length === 0) {
    throw new Error('setRecipe requires a non-empty itemId');
  }
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    throw new Error(`Recipe for "${itemId}" must list at least one ingredient`);
  }
  for (const ing of ingredients) {
    if (!isRecipeIngredient(ing)) {
      throw new Error(`Invalid recipe ingredient for "${itemId}": ${JSON.stringify(ing)}`);
    }
  }
  const key = variantId ?? BASE_RECIPE_KEY;
  const recipes = loadRecipes(dir);
  const next: RecipesFile = { ...recipes };
  next[itemId] = { ...(next[itemId] ?? {}), [key]: ingredients.map((i) => ({ ...i })) };
  saveRecipes(next, dir);
  return ingredients.map((i) => ({ ...i }));
}
