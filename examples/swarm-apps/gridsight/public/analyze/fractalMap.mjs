/**
 * Fractal Map Canvas Renderer (US0073)
 *
 * Renders the fractal insight map on a <canvas> with pan, zoom, and click-to-expand.
 * Emits 'nodeClick' CustomEvent with detail {node} when a node is clicked.
 *
 * @module public/analyze/fractalMap.mjs
 *
 * CSS is loaded separately via <link rel="stylesheet" href="/analyze/fractalMap.css">
 * or bundled by the application.
 */

/** Color mapping for insight types */
const INSIGHT_COLORS = {
  correlation: '#3b82f6', // blue
  cluster: '#22c55e',     // green
  outlier: '#ef4444',     // red
  trend: '#f97316',       // orange
  seasonality: '#a855f7', // purple
  type: '#6b7280',        // gray for type nodes
  dataset: '#111827',     // dark for center
  'sub-insight': '#8b5cf6', // violet for sub-insights
};

/** Default options */
const DEFAULT_OPTIONS = {
  minScale: 0.2,
  maxScale: 5,
  hitRadiusMultiplier: 1.2,
};

/**
 * FractalMap class for rendering and interacting with the fractal insight map
 */
export class FractalMap {
  /**
   * @param {HTMLCanvasElement} canvasElement - The canvas element to draw on
   * @param {Object} [options] - Configuration options
   * @param {number} [options.minScale=0.2] - Minimum zoom scale
   * @param {number} [options.maxScale=5] - Maximum zoom scale
   * @param {number} [options.hitRadiusMultiplier=1.2] - Multiplier for hit testing radius
   */
  constructor(canvasElement, options = {}) {
    // Check for canvas-like object (HTMLCanvasElement in browser, or @napi-rs/canvas in Node)
    if (!canvasElement || typeof canvasElement.getContext !== 'function') {
      throw new TypeError('canvasElement must have a getContext method');
    }

    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.options = { ...DEFAULT_OPTIONS, ...options };

    // Transform state
    this.translateX = 0;
    this.translateY = 0;
    this.scale = 1;

    // Interaction state
    this.isPanning = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.nodes = [];

    // Bind event handlers
    this._handlePointerDown = this._handlePointerDown.bind(this);
    this._handlePointerMove = this._handlePointerMove.bind(this);
    this._handlePointerUp = this._handlePointerUp.bind(this);
    this._handleWheel = this._handleWheel.bind(this);
    this._handleClick = this._handleClick.bind(this);

    // Attach event listeners
    this.canvas.addEventListener('pointerdown', this._handlePointerDown);
    this.canvas.addEventListener('pointermove', this._handlePointerMove);
    this.canvas.addEventListener('pointerup', this._handlePointerUp);
    this.canvas.addEventListener('pointerleave', this._handlePointerUp);
    this.canvas.addEventListener('wheel', this._handleWheel, { passive: false });
    this.canvas.addEventListener('click', this._handleClick);

    // Set touch-action to prevent page scroll during gestures
    this.canvas.style.touchAction = 'none';

    // Initial draw
    this._draw();
  }

  /**
   * Draw the fractal map with the given nodes
   * @param {Array} nodes - Array of node objects from computeFractalLayout
   */
  draw(nodes) {
    this.nodes = nodes || [];
    this._draw();
  }

  /** Scale and centre the map so every node (and its label room) is inside the canvas. */
  fitToView(padding = 40) {
    if (!this.nodes.length) { this._draw(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of this.nodes) {
      const r = (n.radius ?? 10) + 14;
      x0 = Math.min(x0, n.x - r); y0 = Math.min(y0, n.y - r); x1 = Math.max(x1, n.x + r); y1 = Math.max(y1, n.y + r);
    }
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const fit = Math.min((this.canvas.width - 2 * padding) / w, (this.canvas.height - 2 * padding) / h);
    this.scale = Math.max(this.options.minScale ?? 0.1, Math.min(this.options.maxScale ?? 5, fit));
    this.translateX = this.canvas.width / 2 - (x0 + w / 2) * this.scale;
    this.translateY = this.canvas.height / 2 - (y0 + h / 2) * this.scale;
    this._draw();
  }

  /** A pointer event's position in canvas pixels (the canvas may be shown smaller than its pixel size, e.g. on a phone). */
  _canvasPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    const kx = rect.width ? this.canvas.width / rect.width : 1, ky = rect.height ? this.canvas.height / rect.height : 1;
    return { x: (event.clientX - rect.left) * kx, y: (event.clientY - rect.top) * ky };
  }

  /**
   * Internal draw method
   * @private
   */
  _draw() {
    const ctx = this.ctx;
    const canvas = this.canvas;

    // Clear canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Apply transform
    ctx.translate(this.translateX, this.translateY);
    ctx.scale(this.scale, this.scale);

    // Draw connections first (lines behind nodes)
    this._drawConnections();

    // Draw nodes
    this._drawNodes();
  }

  /**
   * Draw connecting lines between parent and child nodes
   * @private
   */
  _drawConnections() {
    const ctx = this.ctx;
    const nodeMap = new Map(this.nodes.map(n => [n.id, n]));

    ctx.strokeStyle = '#9ca3af'; // gray-400
    ctx.lineWidth = 1.5 / this.scale; // Keep line width constant in screen space

    for (const node of this.nodes) {
      if (!node.parentId) continue;

      const parent = nodeMap.get(node.parentId);
      if (!parent) continue;

      // Only draw if both parent and node are expanded
      if (!parent.expanded || !node.expanded) continue;

      ctx.beginPath();
      ctx.moveTo(parent.x, parent.y);
      ctx.lineTo(node.x, node.y);
      ctx.stroke();
    }
  }

  /**
   * Draw all nodes
   * @private
   */
  _drawNodes() {
    const ctx = this.ctx;

    for (const node of this.nodes) {
      // Skip drawing if parent is not expanded (except center and type nodes)
      if (node.parentId) {
        const parent = this.nodes.find(n => n.id === node.parentId);
        if (parent && !parent.expanded) continue;
      }

      this._drawNode(node);
    }
  }

  /**
   * Draw a single node
   * @param {Object} node - Node object
   * @private
   */
  _drawNode(node) {
    const ctx = this.ctx;
    const { x, y, radius, label, insightType, expanded, children } = node;

    // Determine color
    const color = INSIGHT_COLORS[insightType] || INSIGHT_COLORS.type;

    // Draw circle
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();

    // Draw border for expanded nodes with children
    if (children && children.length > 0) {
      ctx.strokeStyle = expanded ? '#374151' : '#9ca3af';
      ctx.lineWidth = 2 / this.scale;
      ctx.stroke();
    }

    // Draw label
    ctx.fillStyle = '#111827';
    ctx.font = `${Math.max(10, radius * 0.8)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);

    // Draw expand/collapse indicator for nodes with children
    if (children && children.length > 0) {
      const indicatorRadius = radius * 0.4;
      ctx.beginPath();
      ctx.arc(x, y, indicatorRadius, 0, 2 * Math.PI);
      ctx.fillStyle = expanded ? '#374151' : '#9ca3af';
      ctx.fill();

      // Draw plus/minus sign
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 / this.scale;
      ctx.lineCap = 'round';

      // Horizontal line (always)
      ctx.beginPath();
      ctx.moveTo(x - indicatorRadius * 0.5, y);
      ctx.lineTo(x + indicatorRadius * 0.5, y);
      ctx.stroke();

      // Vertical line for expanded (minus sign)
      if (expanded) {
        ctx.beginPath();
        ctx.moveTo(x, y - indicatorRadius * 0.5);
        ctx.lineTo(x, y + indicatorRadius * 0.5);
        ctx.stroke();
      }
    }
  }

  /**
   * Export the currently visible map as a standalone SVG document.
   *
   * The SVG uses the same world-to-screen transform as the Canvas renderer,
   * so node positions, radii, and link widths match the current pan/zoom view.
   *
   * @returns {string} SVG markup, ready to save as an .svg file or Blob
   */
  exportSVG() {
    const { width, height } = this.canvas;
    const { translateX, translateY, scale } = this;
    const viewBox = `${-translateX / scale} ${-translateY / scale} ${width / scale} ${height / scale}`;
    const nodeMap = new Map(this.nodes.map(node => [node.id, node]));
    const visibleNodes = this.nodes.filter(node => {
      if (!node.parentId) return true;
      const parent = nodeMap.get(node.parentId);
      return !parent || parent.expanded;
    });
    const visibleIds = new Set(visibleNodes.map(node => node.id));
    const escapeXML = value => String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
    const number = value => Number(value).toString();

    const lines = [];
    for (const node of visibleNodes) {
      if (!node.parentId || !node.expanded) continue;
      const parent = nodeMap.get(node.parentId);
      if (!parent || !parent.expanded || !visibleIds.has(parent.id)) continue;
      lines.push(`    <line x1="${number(parent.x)}" y1="${number(parent.y)}" x2="${number(node.x)}" y2="${number(node.y)}" stroke="#9ca3af" stroke-width="${number(1.5 / scale)}" />`);
    }

    const circlesAndLabels = visibleNodes.map(node => {
      const color = INSIGHT_COLORS[node.insightType] || INSIGHT_COLORS.type;
      const fontSize = Math.max(10, node.radius * 0.8);
      const border = node.children && node.children.length > 0
        ? ` stroke="${node.expanded ? '#374151' : '#9ca3af'}" stroke-width="${number(2 / scale)}"`
        : '';
      return [
        `    <circle data-node-id="${escapeXML(node.id)}" cx="${number(node.x)}" cy="${number(node.y)}" r="${number(node.radius)}" fill="${color}"${border} />`,
        `    <text data-node-id="${escapeXML(node.id)}" x="${number(node.x)}" y="${number(node.y)}" text-anchor="middle" dominant-baseline="middle" font-size="${number(fontSize)}">${escapeXML(node.label)}</text>`,
      ].join('\n');
    }).join('\n');

    return [
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + number(width) + '" height="' + number(height) + '" viewBox="' + viewBox + '">',
      '  <style>',
      '    text { fill: #111827; font-family: system-ui, sans-serif; }',
      '  </style>',
      `  <g transform="translate(${number(translateX)} ${number(translateY)}) scale(${number(scale)})">`,
      ...lines,
      circlesAndLabels,
      '  </g>',
      '</svg>',
    ].join('\n');
  }

  /**
   * Handle pointer down (start pan)
   * @param {PointerEvent} event
   * @private
   */
  _handlePointerDown(event) {
    if (event.button !== 0) return; // Only left button / primary touch

    this.isPanning = true;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
    if (typeof this.canvas.setPointerCapture === 'function') {
      this.canvas.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
  }

  /**
   * Handle pointer move (pan)
   * @param {PointerEvent} event
   * @private
   */
  _handlePointerMove(event) {
    if (!this.isPanning) return;

    const dx = event.clientX - this.lastPointerX;
    const dy = event.clientY - this.lastPointerY;

    this.translateX += dx / this.scale;
    this.translateY += dy / this.scale;

    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    this._draw();
    event.preventDefault();
  }

  /**
   * Handle pointer up (end pan)
   * @param {PointerEvent} event
   * @private
   */
  _handlePointerUp(event) {
    if (!this.isPanning) return;

    this.isPanning = false;
    if (typeof this.canvas.releasePointerCapture === 'function') {
      this.canvas.releasePointerCapture(event.pointerId);
    }
  }

  /**
   * Handle wheel (zoom)
   * @param {WheelEvent} event
   * @private
   */
  _handleWheel(event) {
    event.preventDefault();

    const { x: clientX, y: clientY } = this._canvasPoint(event);

    // Convert to canvas coordinates (before transform)
    const canvasX = (clientX - this.translateX) / this.scale;
    const canvasY = (clientY - this.translateY) / this.scale;

    // Calculate zoom factor
    const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.max(this.options.minScale, Math.min(this.options.maxScale, this.scale * zoomFactor));

    if (newScale === this.scale) return;

    // Adjust translation to zoom around cursor
    this.translateX = clientX - canvasX * newScale;
    this.translateY = clientY - canvasY * newScale;
    this.scale = newScale;

    this._draw();
  }

  /**
   * Handle click (expand/collapse node)
   * @param {MouseEvent} event
   * @private
   */
  _handleClick(event) {
    const { x: clientX, y: clientY } = this._canvasPoint(event);

    // Convert to canvas coordinates
    const canvasX = (clientX - this.translateX) / this.scale;
    const canvasY = (clientY - this.translateY) / this.scale;

    // Find nearest node within hit radius
    let nearestNode = null;
    let nearestDistance = Infinity;

    for (const node of this.nodes) {
      // Skip if parent is not expanded
      if (node.parentId) {
        const parent = this.nodes.find(n => n.id === node.parentId);
        if (parent && !parent.expanded) continue;
      }

      const dx = node.x - canvasX;
      const dy = node.y - canvasY;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const hitRadius = node.radius * this.options.hitRadiusMultiplier * this.scale;

      if (distance < hitRadius && distance < nearestDistance) {
        nearestDistance = distance;
        nearestNode = node;
      }
    }

    if (nearestNode) {
      // Toggle expanded state if node has children
      if (nearestNode.children && nearestNode.children.length > 0) {
        nearestNode.expanded = !nearestNode.expanded;
        this._draw();
      }

      // Emit nodeClick event
      const nodeClickEvent = new CustomEvent('nodeClick', {
        detail: { node: nearestNode },
        bubbles: true,
        composed: true,
      });
      this.canvas.dispatchEvent(nodeClickEvent);
    }
  }

  /**
   * Get current transform state
   * @returns {{translateX: number, translateY: number, scale: number}}
   */
  getTransform() {
    return {
      translateX: this.translateX,
      translateY: this.translateY,
      scale: this.scale,
    };
  }

  /**
   * Set transform state
   * @param {{translateX: number, translateY: number, scale: number}} transform
   */
  setTransform(transform) {
    this.translateX = transform.translateX ?? this.translateX;
    this.translateY = transform.translateY ?? this.translateY;
    this.scale = Math.max(this.options.minScale, Math.min(this.options.maxScale, transform.scale ?? this.scale));
    this._draw();
  }

  /**
   * Reset transform to initial state
   */
  resetTransform() {
    this.translateX = 0;
    this.translateY = 0;
    this.scale = 1;
    this._draw();
  }

  /**
   * Clean up event listeners
   */
  destroy() {
    this.canvas.removeEventListener('pointerdown', this._handlePointerDown);
    this.canvas.removeEventListener('pointermove', this._handlePointerMove);
    this.canvas.removeEventListener('pointerup', this._handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this._handlePointerUp);
    this.canvas.removeEventListener('wheel', this._handleWheel);
    this.canvas.removeEventListener('click', this._handleClick);
  }

  /**
   * Export the fractal map as a markdown outline
   * @returns {string} Markdown string with hierarchical bullet points
   */
  exportMarkdown() {
    const lines = [];
    
    // Find center node (dataset)
    const centerNode = this.nodes.find(n => n.insightType === 'dataset');
    if (!centerNode) {
      return '# Dataset\n'; // Fallback
    }
    
    // Start with H1 for dataset
    lines.push(`# ${centerNode.label}`);
    
    // Get type nodes (children of center)
    const typeNodes = this.nodes.filter(n => centerNode.children?.includes(n.id));
    
    // Process each type node (H2 level)
    for (const typeNode of typeNodes) {
      this._exportNodeMarkdown(typeNode, 2, lines);
    }
    
    return lines.join('\n');
  }

  /**
   * Recursively export a node and its children as markdown
   * @param {Object} node - Node to export
   * @param {number} level - Heading level (2 for type, 3 for insight, 4 for sub-insight)
   * @param {string[]} lines - Array to append markdown lines to
   * @private
   */
  _exportNodeMarkdown(node, level, lines) {
    const headingPrefix = '#'.repeat(level);
    const checkbox = node.expanded ? '[x]' : '[ ]';
    
    // Build label with metrics
    let label = node.label;
    const insightRef = node.insightRef;
    
    if (insightRef) {
      const metrics = [];
      
      // Add metrics based on insight type
      if (node.insightType === 'correlation' && insightRef.value !== undefined) {
        metrics.push(`r=${insightRef.value.toFixed(3)}`);
      } else if (node.insightType === 'cluster') {
        if (insightRef.size !== undefined) metrics.push(`size=${insightRef.size}`);
        if (insightRef.silhouette !== undefined) metrics.push(`silhouette=${insightRef.silhouette.toFixed(2)}`);
      } else if (node.insightType === 'outlier' && insightRef.count !== undefined) {
        metrics.push(`count=${insightRef.count}`);
      } else if (node.insightType === 'trend' && insightRef.slope !== undefined) {
        metrics.push(`slope=${insightRef.slope.toFixed(3)}`);
      } else if (node.insightType === 'seasonality' && insightRef.period !== undefined) {
        metrics.push(`period=${insightRef.period}`);
      }
      
      if (metrics.length > 0) {
        label += ` (${metrics.join(', ')})`;
      }
    }
    
    // Add line with checkbox and heading
    const indent = '  '.repeat(level - 2);
    lines.push(`${indent}- ${checkbox} ${headingPrefix} ${label}`);
    
    // Process children if expanded
    if (node.expanded && node.children && node.children.length > 0) {
      for (const childId of node.children) {
        const childNode = this.nodes.find(n => n.id === childId);
        if (childNode) {
          this._exportNodeMarkdown(childNode, level + 1, lines);
        }
      }
    }
  }
}

export default FractalMap;