/**
 * Convex is optional for the web app.
 *
 * Without VITE_CONVEX_URL the public pages (tool store, docs, tool docs, start
 * here, playground …) still work; pages that need sign-in or the Convex
 * backend show <ConvexRequired /> instead. Run `npx convex dev` once to create
 * a deployment — it writes VITE_CONVEX_URL to .env.local.
 */
export const convexUrl: string | undefined =
  (import.meta.env.VITE_CONVEX_URL as string | undefined)?.trim() || undefined;

export const hasConvex = Boolean(convexUrl);
