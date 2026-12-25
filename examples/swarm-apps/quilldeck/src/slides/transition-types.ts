/**
 * Transition type definitions for QuillDeck slide editor.
 * Provides TypeScript interfaces for per-slide transitions.
 */

/**
 * Supported transition types.
 */
export type TransitionType = 'fade' | 'push' | 'zoom';

/**
 * Direction for directional transitions (push).
 */
export type TransitionDirection = 'left' | 'right' | 'up' | 'down';

/**
 * Per-slide transition configuration.
 */
export interface TransitionConfig {
  /** Transition type: fade (opacity cross-fade), push (translate), zoom (scale+opacity) */
  type: TransitionType;
  /** Duration in milliseconds; default 300, clamped to 0-5000 */
  duration: number;
  /** Direction for push transitions (default 'left') */
  direction?: TransitionDirection;
}

/**
 * Transition type enum-like constant.
 */
export const TransitionTypeEnum = {
  FADE: 'fade' as TransitionType,
  PUSH: 'push' as TransitionType,
  ZOOM: 'zoom' as TransitionType
};

/**
 * Default transition duration in milliseconds.
 * Matches PowerPoint 'Fast/Medium/Slow' range midpoint.
 */
export const DEFAULT_TRANSITION_DURATION = 300;

/**
 * Minimum allowed transition duration in milliseconds.
 */
export const MIN_TRANSITION_DURATION = 0;

/**
 * Maximum allowed transition duration in milliseconds.
 * Rationale: matches PowerPoint 'Fast/Medium/Slow' range.
 */
export const MAX_TRANSITION_DURATION = 5000;
