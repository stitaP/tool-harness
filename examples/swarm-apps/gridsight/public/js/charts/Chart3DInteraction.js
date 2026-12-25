// GridSight 3D Chart Mouse Interaction (US0051)
// Handles rotate, zoom, pan for 3D charts with mouse and touch

/**
 * @typedef {Object} ViewState
 * @property {number} yaw - Yaw rotation in radians (left/right)
 * @property {number} pitch - Pitch rotation in radians (up/down)
 * @property {number} distance - Camera distance from target
 * @property {number} panX - Pan offset X in world space
 * @property {number} panY - Pan offset Y in world space
 * @property {number} panZ - Pan offset Z in world space
 */

/**
 * @typedef {Object} InteractionConfig
 * @property {number} [rotateSensitivity=0.005] - Rotation sensitivity per pixel
 * @property {number} [zoomSensitivity=0.001] - Zoom sensitivity per wheel delta
 * @property {number} [panSensitivity=0.01] - Pan sensitivity per pixel
 * @property {number} [minDistance=1] - Minimum camera distance
 * @property {number} [maxDistance=100] - Maximum camera distance
 * @property {number} [minPitch=-Math.PI/2 + 0.01] - Minimum pitch (radians)
 * @property {number} [maxPitch=Math.PI/2 - 0.01] - Maximum pitch (radians)
 */

export class Chart3DInteraction {
  /**
   * @param {HTMLCanvasElement} canvas - The canvas element to attach to
   * @param {InteractionConfig} [config={}] - Configuration options
   */
  constructor(canvas, config = {}) {
    this.canvas = canvas;
    this.config = {
      rotateSensitivity: 0.005,
      zoomSensitivity: 0.001,
      panSensitivity: 0.01,
      minDistance: 1,
      maxDistance: 100,
      minPitch: -Math.PI / 2 + 0.01,
      maxPitch: Math.PI / 2 - 0.01,
      ...config
    };

    // Camera state using spherical coordinates
    this.yaw = 0;       // Rotation around Y axis (left/right)
    this.pitch = 0;     // Rotation around X axis (up/down)
    this.distance = 10; // Distance from target
    this.panX = 0;      // Target pan X
    this.panY = 0;      // Target pan Y
    this.panZ = 0;      // Target pan Z

    // Interaction state
    this.isDragging = false;
    this.isPanning = false;
    this.lastClientX = 0;
    this.lastClientY = 0;
    this.pointerId = null;

    // Bind event handlers
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onContextMenu = this._onContextMenu.bind(this);

    // Attach event listeners
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this._onContextMenu);

    // Initialize view matrix
    this._viewMatrix = new Float32Array(16);
    this._updateViewMatrix();
  }

  /**
   * Handle pointer down (mouse/touch)
   * @param {PointerEvent} event
   */
  _onPointerDown(event) {
    // Left button (0) = rotate, Right button (2) = pan
    const isLeftButton = event.button === 0;
    const isRightButton = event.button === 2;

    if (!isLeftButton && !isRightButton) return;

    event.preventDefault();
    this.canvas.setPointerCapture(event.pointerId);

    this.isDragging = true;
    this.isPanning = isRightButton;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.pointerId = event.pointerId;
  }

  /**
   * Handle pointer move
   * @param {PointerEvent} event
   */
  _onPointerMove(event) {
    if (!this.isDragging || event.pointerId !== this.pointerId) return;

    event.preventDefault();

    const dx = event.clientX - this.lastClientX;
    const dy = event.clientY - this.lastClientY;

    if (this.isPanning) {
      // Right drag: pan the target point
      // Pan in screen space, converted to world space
      const panX = dx * this.config.panSensitivity * (this.distance / 10);
      const panY = -dy * this.config.panSensitivity * (this.distance / 10);

      // Convert screen-space pan to world-space pan based on camera orientation
      const cosYaw = Math.cos(this.yaw);
      const sinYaw = Math.sin(this.yaw);
      const cosPitch = Math.cos(this.pitch);
      const sinPitch = Math.sin(this.pitch);

      // Right vector (camera local X)
      const rightX = cosYaw;
      const rightY = 0;
      const rightZ = -sinYaw;

      // Up vector (camera local Y) - projected to horizontal plane
      const upX = sinYaw * sinPitch;
      const upY = cosPitch;
      const upZ = cosYaw * sinPitch;

      this.panX += panX * rightX + panY * upX;
      this.panY += panX * rightY + panY * upY;
      this.panZ += panX * rightZ + panY * upZ;
    } else {
      // Left drag: rotate camera around target
      this.yaw += dx * this.config.rotateSensitivity;
      this.pitch -= dy * this.config.rotateSensitivity;

      // Clamp pitch to avoid gimbal lock
      this.pitch = Math.max(this.config.minPitch, Math.min(this.config.maxPitch, this.pitch));
    }

    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;

    this._updateViewMatrix();
  }

  /**
   * Handle pointer up
   * @param {PointerEvent} event
   */
  _onPointerUp(event) {
    if (event.pointerId !== this.pointerId) return;

    this.canvas.releasePointerCapture(event.pointerId);
    this.isDragging = false;
    this.isPanning = false;
    this.pointerId = null;
  }

  /**
   * Handle wheel zoom
   * @param {WheelEvent} event
   */
  _onWheel(event) {
    event.preventDefault();

    // Zoom in/out based on wheel delta
    const zoomFactor = event.deltaY > 0 ? 1.1 : 0.9;
    this.distance *= zoomFactor;

    // Clamp distance
    this.distance = Math.max(this.config.minDistance, Math.min(this.config.maxDistance, this.distance));

    this._updateViewMatrix();
  }

  /**
   * Prevent context menu on right click
   * @param {MouseEvent} event
   */
  _onContextMenu(event) {
    event.preventDefault();
  }

  /**
   * Update the view matrix from spherical coordinates
   * @private
   */
  _updateViewMatrix() {
    // Camera position in spherical coordinates
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = Math.sin(this.yaw);

    // Eye position relative to target
    const eyeX = this.panX + this.distance * cosPitch * sinYaw;
    const eyeY = this.panY + this.distance * sinPitch;
    const eyeZ = this.panZ + this.distance * cosPitch * cosYaw;

    // Target point
    const centerX = this.panX;
    const centerY = this.panY;
    const centerZ = this.panZ;

    // Up vector (world up)
    const upX = 0;
    const upY = 1;
    const upZ = 0;

    // Compute view matrix using lookAt
    this._viewMatrix = this._lookAt(
      [eyeX, eyeY, eyeZ],
      [centerX, centerY, centerZ],
      [upX, upY, upZ]
    );
  }

  /**
   * Create a lookAt view matrix
   * @param {number[]} eye - Camera position
   * @param {number[]} center - Target position
   * @param {number[]} up - Up vector
   * @returns {Float32Array} 4x4 view matrix (column-major)
   * @private
   */
  _lookAt(eye, center, up) {
    const f = [
      center[0] - eye[0],
      center[1] - eye[1],
      center[2] - eye[2]
    ];
    const flen = Math.sqrt(f[0]*f[0] + f[1]*f[1] + f[2]*f[2]);
    f[0] /= flen; f[1] /= flen; f[2] /= flen;

    const s = [
      f[1] * up[2] - f[2] * up[1],
      f[2] * up[0] - f[0] * up[2],
      f[0] * up[1] - f[1] * up[0]
    ];
    const slen = Math.sqrt(s[0]*s[0] + s[1]*s[1] + s[2]*s[2]);
    s[0] /= slen; s[1] /= slen; s[2] /= slen;

    const u = [
      s[1] * f[2] - s[2] * f[1],
      s[2] * f[0] - s[0] * f[2],
      s[0] * f[1] - s[1] * f[0]
    ];

    // Translation components (column-major)
    const tx = -(s[0] * eye[0] + s[1] * eye[1] + s[2] * eye[2]);
    const ty = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]);
    const tz = -(-f[0] * eye[0] + -f[1] * eye[1] + -f[2] * eye[2]);

    return new Float32Array([
      s[0], u[0], -f[0], 0,
      s[1], u[1], -f[1], 0,
      s[2], u[2], -f[2], 0,
      tx, ty, tz, 1
    ]);
  }

  /**
   * Get the current view matrix
   * @returns {Float32Array} 4x4 view matrix (column-major)
   */
  getViewMatrix() {
    return this._viewMatrix;
  }

  /**
   * Get the current camera state for serialization
   * @returns {ViewState}
   */
  getViewState() {
    return {
      yaw: this.yaw,
      pitch: this.pitch,
      distance: this.distance,
      panX: this.panX,
      panY: this.panY,
      panZ: this.panZ
    };
  }

  /**
   * Set camera state from serialized data
   * @param {ViewState} state
   */
  setViewState(state) {
    if (typeof state.yaw === 'number') this.yaw = state.yaw;
    if (typeof state.pitch === 'number') this.pitch = state.pitch;
    if (typeof state.distance === 'number') this.distance = state.distance;
    if (typeof state.panX === 'number') this.panX = state.panX;
    if (typeof state.panY === 'number') this.panY = state.panY;
    if (typeof state.panZ === 'number') this.panZ = state.panZ;

    // Clamp values
    this.pitch = Math.max(this.config.minPitch, Math.min(this.config.maxPitch, this.pitch));
    this.distance = Math.max(this.config.minDistance, Math.min(this.config.maxDistance, this.distance));

    this._updateViewMatrix();
  }

  /**
   * Serialize camera state to JSON string
   * @returns {string}
   */
  toJSON() {
    return JSON.stringify(this.getViewState());
  }

  /**
   * Restore camera state from JSON string
   * @param {string} json
   */
  fromJSON(json) {
    const state = JSON.parse(json);
    this.setViewState(state);
  }

  /**
   * Clean up event listeners
   */
  destroy() {
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    
    // Release pointer capture if active
    if (this.isDragging && this.pointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this.pointerId);
      } catch (e) {
        // Ignore if capture already released
      }
    }
  }
}

export default Chart3DInteraction;