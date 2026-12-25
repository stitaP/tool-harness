/**
 * Transition engine for QuillDeck slide editor.
 * Implements fade, push and zoom transitions between slides using the
 * Web Animations API. Slide canvas coordinate system: 100% = slide
 * width/height; push translates ±100%, zoom scales from 1.0.
 */

import {
  DEFAULT_TRANSITION_DURATION,
  MIN_TRANSITION_DURATION,
  MAX_TRANSITION_DURATION
} from './transition-types.ts';

export { DEFAULT_TRANSITION_DURATION, MIN_TRANSITION_DURATION, MAX_TRANSITION_DURATION };

/**
 * Clamp a transition duration to the allowed 0-5000ms range.
 * Rationale: matches PowerPoint 'Fast/Medium/Slow' range.
 * @param {number} duration - requested duration in ms
 * @returns {number} clamped duration in ms
 */
export function clampDuration(duration) {
  if (typeof duration !== 'number' || Number.isNaN(duration)) {
    return DEFAULT_TRANSITION_DURATION;
  }
  return Math.min(MAX_TRANSITION_DURATION, Math.max(MIN_TRANSITION_DURATION, duration));
}

/**
 * Normalize a transition config: fill defaults and clamp duration.
 * @param {object} transition - {type, duration, direction?}
 * @returns {{type: string, duration: number, direction: string}}
 */
export function normalizeTransition(transition = {}) {
  const type = transition.type || 'fade';
  return {
    type,
    duration: clampDuration(transition.duration ?? DEFAULT_TRANSITION_DURATION),
    direction: transition.direction || 'left'
  };
}

/**
 * Compute the keyframes for a transition.
 * Coordinate system: 100% = slide width/height.
 * @param {string} type - 'fade' | 'push' | 'zoom'
 * @param {string} role - 'from' (outgoing slide) or 'to' (incoming slide)
 * @param {string} direction - 'left' | 'right' | 'up' | 'down'
 * @returns {{from: object, to: object}} Web Animations keyframes
 */
export function buildKeyframes(type, role, direction = 'left') {
  switch (type) {
    case 'push': {
      // direction 'left': new slide enters from the right, old slide exits to the left
      const axis = direction === 'up' || direction === 'down' ? 'Y' : 'X';
      const sign = direction === 'left' || direction === 'up' ? 1 : -1;
      if (role === 'from') {
        return { from: { transform: `translate${axis}(0%)`, opacity: 1 }, to: { transform: `translate${axis}(${-sign * 100}%)`, opacity: 1 } };
      }
      return { from: { transform: `translate${axis}(${sign * 100}%)`, opacity: 1 }, to: { transform: `translate${axis}(0%)`, opacity: 1 } };
    }
    case 'zoom': {
      if (role === 'from') {
        return { from: { transform: 'scale(1)', opacity: 1 }, to: { transform: 'scale(1.2)', opacity: 0 } };
      }
      return { from: { transform: 'scale(0.8)', opacity: 0 }, to: { transform: 'scale(1)', opacity: 1 } };
    }
    case 'fade':
    default: {
      if (role === 'from') {
        return { from: { opacity: 1 }, to: { opacity: 0 } };
      }
      return { from: { opacity: 0 }, to: { opacity: 1 } };
    }
  }
}

/**
 * TransitionEngine plays transitions between two slide elements.
 */
export class TransitionEngine {
  constructor(options = {}) {
    this.easing = options.easing || 'ease-in-out';
    /** Active animations, for cleanup */
    this.activeAnimations = [];
  }

  /**
   * Play a transition from one slide element to another.
   * @param {Element} fromSlide - outgoing slide element
   * @param {Element} toSlide - incoming slide element
   * @param {object} transition - {type: 'fade'|'push'|'zoom', duration, direction?}
   * @returns {Promise<void>} resolves when the transition completes
   */
  play(fromSlide, toSlide, transition = {}) {
    const config = normalizeTransition(transition);
    const keyframesFrom = buildKeyframes(config.type, 'from', config.direction);
    const keyframesTo = buildKeyframes(config.type, 'to', config.direction);

    const options = { duration: config.duration, easing: this.easing, fill: 'forwards' };

    const animations = [];
    if (fromSlide && typeof fromSlide.animate === 'function') {
      animations.push(fromSlide.animate([keyframesFrom.from, keyframesFrom.to], options));
    }
    if (toSlide && typeof toSlide.animate === 'function') {
      animations.push(toSlide.animate([keyframesTo.from, keyframesTo.to], options));
    }
    this.activeAnimations.push(...animations);

    const finished = animations.length > 0
      ? Promise.all(animations.map(a => a.finished))
      : Promise.resolve();

    return finished.then(() => {
      this.cleanup(animations);
    });
  }

  /**
   * Cancel and remove animations (cleanup after playback or on abort).
   * @param {Animation[]} [animations] - animations to clean; defaults to all active
   */
  cleanup(animations) {
    const targets = animations || this.activeAnimations;
    for (const anim of targets) {
      if (anim && typeof anim.cancel === 'function') {
        try { anim.cancel(); } catch { /* already finished */ }
      }
    }
    if (!animations) {
      this.activeAnimations = [];
    } else {
      this.activeAnimations = this.activeAnimations.filter(a => !targets.includes(a));
    }
  }
}

/**
 * Set the transition on a slide (per-slide transition setting, persisted in the model).
 * @param {Slide} slide - slide model instance
 * @param {object} transition - {type, duration, direction?}
 * @returns {object} the normalized transition stored on the slide
 */
export function setSlideTransition(slide, transition) {
  slide.transition = normalizeTransition(transition);
  return slide.transition;
}

/**
 * Get the transition of a slide (defaults to fade/300ms when unset).
 * @param {Slide} slide - slide model instance
 * @returns {object} normalized transition config
 */
export function getSlideTransition(slide) {
  return normalizeTransition(slide && slide.transition ? slide.transition : { type: 'fade' });
}
