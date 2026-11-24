/**
 * US01516: founders story and production quality display.
 *
 * Plain TypeScript re-export (no JSX, no React) so the project's
 * `tsc --noEmit` keeps passing and Node's test runner can load it.
 */

export { FOUNDERS_STORY_SUMMARY, PRODUCTION_AND_QUALITY } from "../operations.ts";
export {
  validateFounderStory,
  founderStoryFacts,
} from "../lib/founderStory.ts";
export type { FounderStoryInput, FounderStoryValidation } from "../lib/founderStory.ts";
