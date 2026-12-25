/**
 * Animation preset types for QuillDeck slide editor builds.
 * Entrance, emphasis, and exit categories with default durations.
 */

export type AnimationCategoryName = 'entrance' | 'emphasis' | 'exit';

export type AnimationTrigger = 'onClick' | 'afterPrevious' | 'withPrevious';

export interface AnimationPresetInfo {
  category: AnimationCategoryName;
  defaultDuration: number;
}

/* --- Preset defaults --- */

export const ANIMATION_PRESETS: Record<string, AnimationPresetInfo> = {
  // Entrance presets
  fadeIn: { category: 'entrance', defaultDuration: 500 },
  flyInFromLeft: { category: 'entrance', defaultDuration: 500 },
  flyInFromRight: { category: 'entrance', defaultDuration: 500 },
  flyInFromTop: { category: 'entrance', defaultDuration: 500 },
  flyInFromBottom: { category: 'entrance', defaultDuration: 500 },
  zoomIn: { category: 'entrance', defaultDuration: 500 },

  // Emphasis presets
  pulse: { category: 'emphasis', defaultDuration: 1000 },
  shake: { category: 'emphasis', defaultDuration: 500 },
  teeter: { category: 'emphasis', defaultDuration: 500 },

  // Exit presets
  fadeOut: { category: 'exit', defaultDuration: 500 },
  flyOutToLeft: { category: 'exit', defaultDuration: 500 },
  flyOutToRight: { category: 'exit', defaultDuration: 500 },
  flyOutToTop: { category: 'exit', defaultDuration: 500 },
  flyOutToBottom: { category: 'exit', defaultDuration: 500 },
  zoomOut: { category: 'exit', defaultDuration: 500 },
};

// --- Animation type categories ---

export const AnimationCategory = {
  Entrance: 'entrance',
  Emphasis: 'emphasis',
  Exit: 'exit',
} as const;

/* --- Animation sequence model --- */

/**
 * Animation sequence model for a single build animation.
 * Integrates with slide.model.animations array.
 */
export class AnimationSequence {
  shapeId: string;
  preset: string;
  trigger: AnimationTrigger;
  delay: number;
  duration?: number;

  constructor(
    shapeId: string,
    preset: string,
    trigger: AnimationTrigger,
    delay: number,
    duration?: number,
  ) {
    this.shapeId = shapeId;
    this.preset = preset;
    this.trigger = trigger;
    this.delay = delay;
    this.duration = duration;
  }
}

/**
 * BuildAnimationConfig is used when creating a new animation sequence.
 */
export class BuildAnimationConfig {
  preset: string;
  trigger: AnimationTrigger;
  delay: number;

  constructor(preset: string, trigger: AnimationTrigger, delay: number) {
    this.preset = preset;
    this.trigger = trigger;
    this.delay = delay;
  }
}
