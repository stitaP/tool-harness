/**
 * Animation preset types for QuillDeck slide editor builds.
 * Entrance, emphasis, and exit categories with default durations.
 */

/* --- Preset defaults --- */

export const ANIMATION_PRESETS = {
  // Entrance presets
  fadeIn: { category: 'entrance', defaultDuration: 500 },
  flyInFromLeft: { category: 'entrance', defaultDuration: 500 },
  flyInFromRight: { category: 'entrance', defaultDuration: 500 },
  flyInFromTop: { category: 'entrance', defaultDuration: 500 },
  flyInFromBottom: { category: 'entrance', defaultDuration: 500 },
  zoomIn: { category: 'entrance', defaultDuration: 500 },
  pulse: { category: 'emphasis', defaultDuration: 1000 },

  // Emphasis presets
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
};

/* --- Animation sequence model --- */

/**
 * Animation sequence model for a single build animation.
 * Integrates with slide.model.animations array.
 */
export class AnimationSequence {
  constructor(shapeId, preset, trigger, delay, duration) {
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
  constructor(preset, trigger, delay) {
    this.preset = preset;
    this.trigger = trigger;
    this.delay = delay;
  }
}