// GridSight 3D Chart Touch Interaction (US0052)
// Touch interaction layer using composition with Chart3DInteraction:
// one-finger rotate, two-finger pinch zoom, two-finger pan

import { Chart3DInteraction } from './Chart3DInteraction.js';

/**
 * @typedef {Object} TouchConfig
 * @property {number} [rotateSensitivity=0.005] - Rotation sensitivity per pixel
 * @property {number} [zoomSensitivity=0.01] - Zoom sensitivity per pinch distance ratio
 * @property {number} [panSensitivity=0.01] - Pan sensitivity per pixel
 * @property {number} [minDistance=1] - Minimum camera distance
 * @property {number} [maxDistance=100] - Maximum camera distance
 * @property {number} [minPitch=-Math.PI/2 + 0.01] - Minimum pitch (radians)
 * @property {number} [maxPitch=Math.PI/2 - 0.01] - Maximum pitch (radians)
 */

/**
 * Chart3DTouch - Touch interaction handler for 3D charts
 * Wraps Chart3DInteraction to add touch-specific gestures:
 * - One finger: rotate (like mouse left drag)
 * - Two fingers: pinch zoom + pan
 */
export class Chart3DTouch {
  /**
   * @param {Chart3DInteraction} interaction - The Chart3DInteraction instance to wrap
   * @param {TouchConfig} [config={}] - Configuration options
   */
  constructor(interaction, config = {}) {
    if (!(interaction instanceof Chart3DInteraction)) {
      throw new Error('Chart3DTouch requires a Chart3DInteraction instance');
    }

    this.interaction = interaction;
    this.canvas = interaction.canvas;
    this.config = {
      rotateSensitivity: 0.005,
      zoomSensitivity: 0.01,
      panSensitivity: 0.01,
      minDistance: 1,
      maxDistance: 100,
      minPitch: -Math.PI / 2 + 0.01,
      maxPitch: Math.PI / 2 - 0.01,
      ...config
    };

    // Touch state
    this.touches = new Map(); // touchId -> {clientX, clientY}
    this.isRotating = false;
    this.isPinching = false;
    this.isPanning = false;
    this.lastTouchDistance = 0;
    this.lastTouchCenterX = 0;
    this.lastTouchCenterY = 0;
    this.lastSingleTouchX = 0;
    this.lastSingleTouchY = 0;

    // Bind event handlers
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onTouchCancel = this._onTouchCancel.bind(this);

    // Attach touch event listeners
    this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', this._onTouchCancel, { passive: false });

    // Ensure touch-action is set to none on canvas to prevent page scroll
    this.canvas.style.touchAction = 'none';
  }

  /**
   * Handle touch start
   * @param {TouchEvent} event
   */
  _onTouchStart(event) {
    // Update touch map
    for (const touch of event.changedTouches) {
      this.touches.set(touch.identifier, {
        clientX: touch.clientX,
        clientY: touch.clientY
      });
    }

    const touchCount = this.touches.size;

    if (touchCount === 1 && event.touches.length > 0) {
      // Single touch: prepare for rotation
      const touch = event.touches[0];
      this.isRotating = true;
      this.lastSingleTouchX = touch.clientX;
      this.lastSingleTouchY = touch.clientY;
      event.preventDefault();
    } else if (touchCount === 2 && event.touches.length >= 2) {
      // Two touches: prepare for pinch zoom and pan
      this.isRotating = false;
      this.isPinching = true;
      this.isPanning = true;

      const touch1 = event.touches[0];
      const touch2 = event.touches[1];

      this.lastTouchDistance = Math.hypot(
        touch1.clientX - touch2.clientX,
        touch1.clientY - touch2.clientY
      );
      this.lastTouchCenterX = (touch1.clientX + touch2.clientX) / 2;
      this.lastTouchCenterY = (touch1.clientY + touch2.clientY) / 2;

      event.preventDefault();
    } else {
      // More than 2 touches or no touches: cancel gestures
      this._resetGestureState();
    }
  }

  /**
   * Handle touch move
   * @param {TouchEvent} event
   */
  _onTouchMove(event) {
    // Update touch positions
    for (const touch of event.changedTouches) {
      if (this.touches.has(touch.identifier)) {
        this.touches.set(touch.identifier, {
          clientX: touch.clientX,
          clientY: touch.clientY
        });
      }
    }

    const touchCount = this.touches.size;

    if (touchCount === 1 && this.isRotating) {
      // Single finger rotate - get touch from internal map
      const touch = this.touches.values().next().value;
      if (touch) {
        const dx = touch.clientX - this.lastSingleTouchX;
        const dy = touch.clientY - this.lastSingleTouchY;

        // Delegate to interaction's rotation logic
        this._rotate(dx, dy);

        this.lastSingleTouchX = touch.clientX;
        this.lastSingleTouchY = touch.clientY;

        event.preventDefault();
      }
    } else if (touchCount === 2 && (this.isPinching || this.isPanning)) {
      // Two fingers: pinch zoom and pan - get touches from internal map
      const touchArray = Array.from(this.touches.values());
      const touch1 = touchArray[0];
      const touch2 = touchArray[1];

      const currentDistance = Math.hypot(
        touch1.clientX - touch2.clientX,
        touch1.clientY - touch2.clientY
      );
      const currentCenterX = (touch1.clientX + touch2.clientX) / 2;
      const currentCenterY = (touch1.clientY + touch2.clientY) / 2;

      // Pinch zoom
      if (this.isPinching && this.lastTouchDistance > 0) {
        const zoomFactor = currentDistance / this.lastTouchDistance;
        this._zoom(zoomFactor);
      }

      // Two-finger pan
      if (this.isPanning) {
        const panX = currentCenterX - this.lastTouchCenterX;
        const panY = currentCenterY - this.lastTouchCenterY;
        this._pan(panX, panY);
      }

      this.lastTouchDistance = currentDistance;
      this.lastTouchCenterX = currentCenterX;
      this.lastTouchCenterY = currentCenterY;

      event.preventDefault();
    }
  }

  /**
   * Handle touch end
   * @param {TouchEvent} event
   */
  _onTouchEnd(event) {
    // Remove ended touches
    for (const touch of event.changedTouches) {
      this.touches.delete(touch.identifier);
    }

    const remainingTouches = this.touches.size;

    if (remainingTouches === 0) {
      // All touches ended
      this._resetGestureState();
    } else if (remainingTouches === 1) {
      // Went from 2 to 1 touch: switch to rotate mode
      this.isPinching = false;
      this.isPanning = false;
      // Get the remaining touch from our internal map
      const remainingTouch = this.touches.values().next().value;
      if (remainingTouch) {
        this.isRotating = true;
        this.lastSingleTouchX = remainingTouch.clientX;
        this.lastSingleTouchY = remainingTouch.clientY;
      }
    } else if (remainingTouches >= 2) {
      // Still 2+ touches: recalculate pinch baseline
      const touchArray = Array.from(this.touches.values());
      const touch1 = touchArray[0];
      const touch2 = touchArray[1];
      this.lastTouchDistance = Math.hypot(
        touch1.clientX - touch2.clientX,
        touch1.clientY - touch2.clientY
      );
      this.lastTouchCenterX = (touch1.clientX + touch2.clientX) / 2;
      this.lastTouchCenterY = (touch1.clientY + touch2.clientY) / 2;
    }
  }

  /**
   * Handle touch cancel
   * @param {TouchEvent} event
   */
  _onTouchCancel(event) {
    this._onTouchEnd(event);
  }

  /**
   * Reset all gesture state
   * @private
   */
  _resetGestureState() {
    this.isRotating = false;
    this.isPinching = false;
    this.isPanning = false;
    this.lastTouchDistance = 0;
    this.lastTouchCenterX = 0;
    this.lastTouchCenterY = 0;
  }

  /**
   * Apply rotation (delegates to interaction's internal state)
   * @param {number} dx - Delta X in pixels
   * @param {number} dy - Delta Y in pixels
   * @private
   */
  _rotate(dx, dy) {
    // Access interaction's private state to apply rotation
    // We use the same sensitivity as the interaction's config
    this.interaction.yaw += dx * this.config.rotateSensitivity;
    this.interaction.pitch -= dy * this.config.rotateSensitivity;

    // Clamp pitch
    this.interaction.pitch = Math.max(
      this.config.minPitch,
      Math.min(this.config.maxPitch, this.interaction.pitch)
    );

    this.interaction._updateViewMatrix();
  }

  /**
   * Apply zoom (pinch)
   * @param {number} zoomFactor - Zoom factor (ratio of current/previous distance)
   * @private
   */
  _zoom(zoomFactor) {
    // Apply zoom sensitivity
    // When pinch distance increases (zoomFactor > 1), we want to zoom IN (distance decreases)
    // When pinch distance decreases (zoomFactor < 1), we want to zoom OUT (distance increases)
    const adjustedFactor = 1 / (1 + (zoomFactor - 1) * this.config.zoomSensitivity * 100);
    this.interaction.distance *= adjustedFactor;

    // Clamp distance
    this.interaction.distance = Math.max(
      this.config.minDistance,
      Math.min(this.config.maxDistance, this.interaction.distance)
    );

    this.interaction._updateViewMatrix();
  }

  /**
   * Apply two-finger pan
   * @param {number} panX - Pan delta X in pixels
   * @param {number} panY - Pan delta Y in pixels
   * @private
   */
  _pan(panX, panY) {
    // Convert screen-space pan to world-space pan based on camera orientation
    // Similar to Chart3DInteraction's panning logic
    const panScale = this.config.panSensitivity * (this.interaction.distance / 10);

    const worldPanX = panX * panScale;
    const worldPanY = -panY * panScale; // Y is inverted in screen space

    const cosYaw = Math.cos(this.interaction.yaw);
    const sinYaw = Math.sin(this.interaction.yaw);
    const cosPitch = Math.cos(this.interaction.pitch);
    const sinPitch = Math.sin(this.interaction.pitch);

    // Right vector (camera local X)
    const rightX = cosYaw;
    const rightY = 0;
    const rightZ = -sinYaw;

    // Up vector (camera local Y) - projected to horizontal plane
    const upX = sinYaw * sinPitch;
    const upY = cosPitch;
    const upZ = cosYaw * sinPitch;

    this.interaction.panX += worldPanX * rightX + worldPanY * upX;
    this.interaction.panY += worldPanX * rightY + worldPanY * upY;
    this.interaction.panZ += worldPanX * rightZ + worldPanY * upZ;

    this.interaction._updateViewMatrix();
  }

  /** Return the wrapped interaction's current camera state. */
  getViewState() {
    return this.interaction.getViewState();
  }

  /** Update the wrapped interaction's camera state. */
  setViewState(state) {
    this.interaction.setViewState(state);
  }

  /** Return the wrapped interaction's current view matrix. */
  getViewMatrix() {
    return this.interaction.getViewMatrix();
  }

  /** Serialize the camera state through the wrapped interaction. */
  toJSON() {
    return this.interaction.toJSON();
  }

  /** Restore a serialized camera state through the wrapped interaction. */
  fromJSON(json) {
    this.interaction.fromJSON(json);
  }

  /**
   * Get the current camera view state from the wrapped interaction.
   * @returns {{yaw:number,pitch:number,distance:number,panX:number,panY:number,panZ:number}}
   */
  getViewState() {
    return this.interaction.getViewState();
  }

  /**
   * Get the current 4x4 view matrix from the wrapped interaction.
   * @returns {Float32Array}
   */
  getViewMatrix() {
    return this.interaction.getViewMatrix();
  }

  /**
   * Apply a camera view state to the wrapped interaction.
   * @param {Object} state
   */
  setViewState(state) {
    this.interaction.setViewState(state);
  }

  /**
   * Serialize the camera state to JSON.
   * @returns {string}
   */
  toJSON() {
    return this.interaction.toJSON();
  }

  /**
   * Restore the camera state from a JSON string.
   * @param {string} json
   */
  fromJSON(json) {
    this.interaction.fromJSON(json);
  }

  /**
   * Clean up event listeners
   */
  destroy() {
    this.canvas.removeEventListener('touchstart', this._onTouchStart);
    this.canvas.removeEventListener('touchmove', this._onTouchMove);
    this.canvas.removeEventListener('touchend', this._onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this._onTouchCancel);
    this.touches.clear();
  }
}

export default Chart3DTouch;