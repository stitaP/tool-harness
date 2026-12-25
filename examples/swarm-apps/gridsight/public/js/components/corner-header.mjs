// GridSight - Corner Header Component
// The small square at the intersection of the column and row header strips.
//
// Plain ES module, no build step.

/**
 * Render the corner header into its container.
 *
 * @param {HTMLElement} container - element with id "corner-header"
 * @param {object} [options]
 * @param {number} [options.headerWidth] - width of the row header strip in px
 * @param {number} [options.headerHeight] - height of the column header strip in px
 * @param {string} [options.label] - accessible label for the corner cell
 * @returns {HTMLElement|null} the rendered corner element, or null when there
 *   is no container.
 */
export function renderCornerHeader(container, options = {}) {
  if (!container) return null;

  const {
    headerWidth = 40,
    headerHeight = 24,
    label = 'Select all cells',
  } = options;

  container.innerHTML = '';
  container.style.width = `${headerWidth}px`;
  container.style.height = `${headerHeight}px`;

  const corner = container.ownerDocument.createElement('div');
  corner.className = 'corner-header-cell';
  corner.setAttribute('role', 'presentation');
  corner.setAttribute('aria-label', label);
  corner.title = label;
  container.appendChild(corner);

  return corner;
}

export default renderCornerHeader;
