/**
 * Layout selector dropdown for slide editor.
 * Provides UI to choose from 5 layout types with icons.
 */

import { LayoutType } from '../../../src/slides/model.mjs';

/**
 * Create a layout selector dropdown element
 * @returns {HTMLSelectElement} The dropdown element
 */
export function createLayoutSelector() {
  const select = document.createElement('select');
  select.id = 'layout-selector';
  select.className = 'layout-selector';

  // Add layout options with icons
  const layouts = [
    { value: LayoutType.blank, label: 'Blank', icon: '⬜' },
    { value: LayoutType.title, label: 'Title', icon: '🅰️' },
    { value: LayoutType.titleContent, label: 'Title + Content', icon: '📄' },
    { value: LayoutType.twoColumn, label: 'Two Columns', icon: '📊' },
    { value: LayoutType.section, label: 'Section', icon: '📝' },
  ];

  for (const layout of layouts) {
    const option = document.createElement('option');
    option.value = layout.value;
    option.textContent = `${layout.icon} ${layout.label}`;
    select.appendChild(option);
  }

  return select;
}

/**
 * Handle layout change event
 * @param {Slide} slide - The slide to update
 * @param {string} newLayout - The new layout type
 * @param {Canvas} canvas - The canvas instance
 */
export function onChange(slide, newLayout, canvas) {
  if (!slide || !canvas) return;

  // Store content from old placeholders
  const oldPlaceholders = new Map();
  slide.placeholders.forEach((p) => {
    if (p.content) {
      oldPlaceholders.set(p.type, p.content);
    }
  });

  // Change the slide layout
  slide.changeLayout(newLayout);

  // Restore content to matching placeholder types
  slide.placeholders.forEach((p) => {
    if (oldPlaceholders.has(p.type)) {
      p.content = oldPlaceholders.get(p.type);
    }
  });

  // Re-render the canvas
  canvas.render();
}

/**
 * Initialize the layout selector with a slide and canvas
 * @param {HTMLElement} container - Container element
 * @param {Slide} slide - The slide to control
 * @param {Canvas} canvas - The canvas instance
 * @returns {HTMLSelectElement} The created selector
 */
export function initLayoutSelector(container, slide, canvas) {
  const selector = createLayoutSelector();

  // Set default layout
  selector.value = LayoutType.titleContent;

  // Handle change events
  selector.addEventListener('change', (e) => {
    onChange(slide, e.target.value, canvas);
  });

  container.appendChild(selector);
  return selector;
}

export default { createLayoutSelector, onChange, initLayoutSelector };
