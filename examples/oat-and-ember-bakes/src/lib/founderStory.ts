/**
 * US01516: founders story and production quality facts.
 *
 * Reuses the owner-approved facts already captured in src/operations.ts
 * (source of truth: owner data given on 2026-11-18) and adds the capture /
 * validation helpers for the founder story workflow.
 */

import { FOUNDERS_STORY_SUMMARY, PRODUCTION_AND_QUALITY } from "../operations.ts";

export interface FounderStoryInput {
  storySummary?: string;
  bakingMethod?: string;
  restingPeriodHours?: number;
}

export interface FounderStoryValidation {
  valid: boolean;
  errors: string[];
}

export function validateFounderStory(
  input: FounderStoryInput,
): FounderStoryValidation {
  const errors: string[] = [];
  const story = (input.storySummary ?? FOUNDERS_STORY_SUMMARY).trim();
  if (story.length < 10) {
    errors.push("founders story summary is too short");
  }
  const bakingMethod = input.bakingMethod ?? PRODUCTION_AND_QUALITY.bakingMethod;
  if (!bakingMethod || bakingMethod.trim().length < 5) {
    errors.push("production baking method is missing");
  }
  const restingHours =
    input.restingPeriodHours ?? PRODUCTION_AND_QUALITY.restingPeriodHours;
  if (!Number.isFinite(restingHours) || restingHours <= 0) {
    errors.push("dough rest period must be a positive number of hours");
  }
  return { valid: errors.length === 0, errors };
}

export function founderStoryFacts(): {
  storySummary: string;
  bakingMethod: string;
  restingPeriodHours: number;
} {
  return {
    storySummary: FOUNDERS_STORY_SUMMARY,
    bakingMethod: PRODUCTION_AND_QUALITY.bakingMethod,
    restingPeriodHours: PRODUCTION_AND_QUALITY.restingPeriodHours,
  };
}
