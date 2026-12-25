/**
 * AnimationEngine for QuillDeck slide editor builds.
 * Implements entrance, emphasis, and exit presets with trigger sequencing
 * and delay accumulation.
 * Uses Web Animations API via shape element's .animate() method.
 */

import { AnimationSequence, BuildAnimationConfig } from './animation-types.js';

/**
 * Default animation duration in ms if not specified in preset or config.
 */
const DEFAULT_ANIMATION_DURATION = 500;

/* Re-export types for test imports */
export { AnimationSequence, BuildAnimationConfig };

/**
 * AnimationEngine plays build animation sequences on a slide.
 * Provides entrance, emphasis, and exit presets with trigger sequencing
 * (onClick, afterPrevious, withPrevious) and delay accumulation.
 */
export class AnimationEngine {

  /**
   * Animation sequence model for a single build animation.
   * Integrates with slide.model.animations array.
   */
  static AnimationSequence = AnimationSequence;

  /**
   * BuildAnimationConfig is used when creating a new animation sequence.
   */
  static BuildAnimationConfig = BuildAnimationConfig;

  /**
   * Play an animation sequence on a slide.
   * Advances on trigger events (onClick, afterPrevious, withPrevious).
   * @param slide - the slide model with shapes array
   * @param animations - array of AnimationSequence to play in order
   * @returns promise that resolves when the full sequence completes
   */
  static async playSequence(slide, animations) {
    if (!animations || animations.length === 0) {
      return Promise.resolve();
    }

    // Sort animations by computed start time (delay accumulation)
    const sorted = this.sortByStartTime(animations);

    // Play each animation with proper trigger sequencing
    let previousFinished = null;

    for (const anim of sorted) {
      // Handle trigger sequencing
      if (previousFinished) {
        await AnimationEngine.handleTrigger(anim.trigger, previousFinished);
      } else if (anim.trigger === 'onClick') {
        // onClick without a previous animation - wait for click
        await AnimationEngine.handleTrigger('onClick', null);
      }

      // Play the single animation
      await AnimationEngine.playSingleAnimation(slide, anim);

      // Mark this animation as finished for the next one
      previousFinished = Promise.resolve();
    }
  }

  /**
   * Sort animations by computed start time based on delay accumulation.
   * Each animation's start = previous start + previous duration + previous delay
   */
  static sortByStartTime(animations) {
    if (!animations || animations.length === 0) {
      return [];
    }

    const sorted = [
      { ...animations[0], computedStart: 0 },
    ];

    for (let i = 1; i < animations.length; i++) {
      const prev = sorted[i - 1];
      // Each animation's start = previous start + previous duration + current delay
      const start = (prev.computedStart || 0) + (prev.duration || 0) + (animations[i].delay || 0);
      sorted[i] = { ...animations[i], computedStart: start };
    }

    return sorted;
  }

  /**
   * Play a single animation sequence for one shape.
   * Builds keyframes from the preset and animates the shape element.
   * @param slide - the slide model
   * @param anim - the AnimationSequence to play
   * @returns promise that resolves when the animation finishes
   */
  static async playSingleAnimation(slide, anim) {
    const { shapeId, preset, delay, duration } = anim;

    // Get preset info
    const presetInfo = ANIMATION_PRESETS[preset];
    const animDuration = duration || (presetInfo ? presetInfo.defaultDuration : DEFAULT_ANIMATION_DURATION);

    // Find the shape element on the slide
    const shapeElement = slide.shapes ? slide.shapes.find(function (s) { return s.id === shapeId; }) : null;
    if (!shapeElement) {
      // Shape not found, skip this animation
      return;
    }

    // Apply delay before starting (if > 0)
    if (delay > 0) {
      await new Promise(function (resolve) { return setTimeout(resolve, delay); });
    }

    // Build keyframes based on preset
    const keyframes = AnimationEngine.buildKeyframes(preset, shapeElement);
    const options = { duration: animDuration, fill: 'forwards' };

    // Animate the shape element using Web Animations API
    if (typeof shapeElement.animate === 'function') {
      const animation = shapeElement.animate(keyframes, options);
      await animation.finished;
    }
  }

  /**
   * Build keyframes for an animation preset on a shape element.
   * Returns {from, to} objects with CSS transform/opacity properties.
   */
  static buildKeyframes(preset, shapeElement) {
    const presetInfo = ANIMATION_PRESETS[preset];
    if (!presetInfo) {
      // Default to fade
      return { from: { opacity: 0 }, to: { opacity: 1 } };
    }

    const category = presetInfo.category;

    // Entrance presets
    if (category === 'entrance') {
      if (preset === 'fadeIn') {
        return { from: { opacity: 0 }, to: { opacity: 1 } };
      }
      if (preset === 'flyInFromLeft') {
        return {
          from: { transform: 'translateX(-100%)', opacity: 0 },
          to: { transform: 'translateX(0)', opacity: 1 },
        };
      }
      if (preset === 'flyInFromRight') {
        return {
          from: { transform: 'translateX(100%)', opacity: 0 },
          to: { transform: 'translateX(0)', opacity: 1 },
        };
      }
      if (preset === 'flyInFromTop') {
        return {
          from: { transform: 'translateY(-100%)', opacity: 0 },
          to: { transform: 'translateY(0)', opacity: 1 },
        };
      }
      if (preset === 'flyInFromBottom') {
        return {
          from: { transform: 'translateY(100%)', opacity: 0 },
          to: { transform: 'translateY(0)', opacity: 1 },
        };
      }
      if (preset === 'zoomIn') {
        return {
          from: { transform: 'scale(0.8)', opacity: 0 },
          to: { transform: 'scale(1)', opacity: 1 },
        };
      }
      return { from: { opacity: 0 }, to: { opacity: 1 } };
    }

    // Emphasis presets
    if (category === 'emphasis') {
      if (preset === 'pulse') {
        return {
          from: { transform: 'scale(1)' },
          to: { transform: 'scale(1.1)' },
        };
      }
      if (preset === 'shake') {
        return {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-10px)' },
        };
      }
      if (preset === 'teeter') {
        return {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(-10deg)' },
        };
      }
      return { from: { opacity: 0 }, to: { opacity: 1 } };
    }

    // Exit presets
    if (category === 'exit') {
      if (preset === 'fadeOut') {
        return { from: { opacity: 1 }, to: { opacity: 0 } };
      }
      if (preset === 'flyOutToLeft') {
        return {
          from: { transform: 'translateX(0)', opacity: 1 },
          to: { transform: 'translateX(-100%)', opacity: 0 },
        };
      }
      if (preset === 'flyOutToRight') {
        return {
          from: { transform: 'translateX(0)', opacity: 1 },
          to: { transform: 'translateX(100%)', opacity: 0 },
        };
      }
      if (preset === 'flyOutToTop') {
        return {
          from: { transform: 'translateY(0)', opacity: 1 },
          to: { transform: 'translateY(-100%)', opacity: 0 },
        };
      }
      if (preset === 'flyOutToBottom') {
        return {
          from: { transform: 'translateY(0)', opacity: 1 },
          to: { transform: 'translateY(100%)', opacity: 0 },
        };
      }
      if (preset === 'zoomOut') {
        return {
          from: { transform: 'scale(1)', opacity: 1 },
          to: { transform: 'scale(0.8)', opacity: 0 },
        };
      }
      return { from: { opacity: 1 }, to: { opacity: 0 } };
    }

    return { from: { opacity: 0 }, to: { opacity: 1 } };
  }

  /**
   * Handle trigger sequencing.
   * 'onClick' - waits for click event before starting
   * 'afterPrevious' - starts after the previous animation finishes
   * 'withPrevious' - starts with the previous animation (staggered start)
   */
  /**
   * Add an animation sequence to the slide model.
   * Integrates with slide.model.animations array.
   */
  static addAnimationSequence(slide, config, shapeId) {
    const { preset, trigger, delay } = config;
    const anim = new AnimationSequence(shapeId, preset, trigger, delay || 0, undefined);
    if (!slide.animations) slide.animations = [];
    slide.animations.push(anim);
    return anim;
  }

  static async handleTrigger(trigger, previousAnimationFinished) {
    switch (trigger) {
      case 'onClick':
        // Wait for click event - in testing this dispatches a click event
        // In production, this would listen for the slide's click event
        return new Promise(function (resolve) {
          var clickHandler = function () {
            resolve();
            document.removeEventListener('click', clickHandler);
          };
          document.addEventListener('click', clickHandler);
        });
      case 'afterPrevious':
        if (previousAnimationFinished) {
          await previousAnimationFinished;
        }
        return;
      case 'withPrevious':
        // Start immediately (plays alongside previous)
        return;
    }
  }
}

/**
 * Animation presets definition
 * Exported for tests and other modules.
 */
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