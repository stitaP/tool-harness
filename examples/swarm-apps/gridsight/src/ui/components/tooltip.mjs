// GridSight Tooltip Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Tooltip position constants
 */
export const TOOLTIP_POSITION = {
  TOP: 'top',
  BOTTOM: 'bottom',
  LEFT: 'left',
  RIGHT: 'right',
};

/**
 * Create a tooltip element
 * @param {Object} options - Tooltip options
 * @param {string} options.text - Tooltip text
 * @param {string} [options.position='top'] - Tooltip position
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLDivElement}
 */
export function createTooltip(options = {}) {
  const { text = '', position = TOOLTIP_POSITION.TOP, document: doc = globalThis.document } = options;

  const tooltip = doc.createElement('div');
  tooltip.className = `gs-tooltip gs-tooltip--${position}`;
  tooltip.textContent = text;

  const arrow = doc.createElement('div');
  arrow.className = `gs-tooltip-arrow`;
  tooltip.appendChild(arrow);

  return tooltip;
}

/**
 * Attach a tooltip to an element
 * @param {Object} options - Attachment options
 * @param {Element} options.target - Target element
 * @param {string} options.text - Tooltip text
 * @param {string} [options.position='top'] - Tooltip position
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Tooltip controller with show/hide methods
 */
export function attachTooltip(options = {}) {
  const { target, text, position = TOOLTIP_POSITION.TOP, document: doc = globalThis.document } = options;

  const wrapper = doc.createElement('div');
  wrapper.className = 'gs-tooltip-wrapper';

  const clone = target.cloneNode(true);
  const tooltip = createTooltip({ text, position, document: doc });

  wrapper.appendChild(clone);
  wrapper.appendChild(tooltip);

  let visible = false;

  return {
    element: wrapper,
    show() {
      if (!visible) {
        wrapper.classList.add('active');
        visible = true;
      }
    },
    hide() {
      if (visible) {
        wrapper.classList.remove('active');
        visible = false;
      }
    },
    toggle() {
      if (visible) {
        this.hide();
      } else {
        this.show();
      }
    },
    isVisible() {
      return visible;
    },
  };
}

/**
 * Create a tooltip wrapper for an element
 * @param {Object} options - Wrapper options
 * @param {Element} options.element - Element to wrap
 * @param {string} options.text - Tooltip text
 * @param {string} [options.position='top'] - Tooltip position
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLDivElement}
 */
export function wrapWithTooltip(options = {}) {
  const { element, text, position = TOOLTIP_POSITION.TOP, document: doc = globalThis.document } = options;

  const wrapper = doc.createElement('div');
  wrapper.className = 'gs-tooltip-wrapper';

  const clone = element.cloneNode(true);
  const tooltip = createTooltip({ text, position, document: doc });

  wrapper.appendChild(clone);
  wrapper.appendChild(tooltip);

  return wrapper;
}