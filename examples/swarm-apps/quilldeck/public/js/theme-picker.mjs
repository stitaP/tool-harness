/**
 * Theme Picker UI Component for QuillDeck slide editor.
 * Displays theme cards with colour swatches and font labels.
 * Works in browser environment only.
 */

import {
  ThemeRegistry,
  getTheme,
  BUILTIN_THEMES,
} from '../../src/slides/theme-registry.mjs';

/**
 * Theme picker element class.
 * Renders theme selection cards with colour swatches and font previews.
 */
export class ThemePicker {
  /**
   * Create a theme picker.
   * @param {Object} options - Configuration options
   * @param {string} options.container - CSS selector for container element
   * @param {Function} options.onThemeSelect - Callback when theme is selected
   */
  constructor(options = {}) {
    this.container = options.container || '#theme-picker';
    this.onThemeSelect = options.onThemeSelect || (() => {});
    this.registry = new ThemeRegistry();
    this.currentTheme = 'office';

    this._init();
  }

  /**
   * Initialize the theme picker UI.
   * @private
   */
  _init() {
    const container = document.querySelector(this.container);
    if (!container) {
      console.warn(`ThemePicker: Container ${this.container} not found`);
      return;
    }

    container.innerHTML = this._render();
    this._attachEventListeners();
  }

  /**
   * Render the theme picker HTML.
   * @returns {string} HTML string for theme picker
   * @private
   */
  _render() {
    const themes = this.registry.listAllThemes();

    return `
      <div class="theme-picker" role="radiogroup" aria-label="Theme selection">
        <h3 class="theme-picker__title">Themes</h3>
        <div class="theme-picker__grid">
          ${themes.map((theme) => this._renderThemeCard(theme)).join('')}
        </div>
      </div>
    `;
  }

  /**
   * Render a single theme card.
   * @param {Object} theme - Theme definition
   * @returns {string} HTML string for theme card
   * @private
   */
  _renderThemeCard(theme) {
    const isSelected = theme.id === this.currentTheme;
    const colourSwatches = theme.colours
      .slice(0, 6)
      .map(
        (colour) =>
          `<div class="theme-swatch" style="background-color: ${colour};" 
           data-index="${theme.colours.indexOf(colour)}"></div>`,
      )
      .join('');

    const fontLabel = `${theme.fonts.heading} / ${theme.fonts.body}`;

    return `
      <div class="theme-card ${isSelected ? 'theme-card--selected' : ''}" 
           data-theme-id="${theme.id}"
           role="radio" 
           aria-checked="${isSelected}"
           tabindex="${isSelected ? '0' : '-1'}">
        <div class="theme-card__header">
          <h4 class="theme-card__name">${theme.name}</h4>
          ${isSelected ? '<span class="theme-card__checkmark">✓</span>' : ''}
        </div>
        <div class="theme-card__colours">
          ${colourSwatches}
        </div>
        <div class="theme-card__fonts">
          <span class="theme-card__font-label">${fontLabel}</span>
        </div>
      </div>
    `;
  }

  /**
   * Attach event listeners to theme cards.
   * @private
   */
  _attachEventListeners() {
    const cards = document.querySelectorAll('.theme-card');

    cards.forEach((card) => {
      card.addEventListener('click', () => {
        const themeId = card.dataset.themeId;
        this.selectTheme(themeId);
      });

      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          const themeId = card.dataset.themeId;
          this.selectTheme(themeId);
        }
      });
    });
  }

  /**
   * Select a theme and trigger callback.
   * @param {string} themeId - Theme identifier to select
   */
  selectTheme(themeId) {
    try {
      const theme = this.registry.getTheme(themeId);
      this.currentTheme = themeId;

      // Update UI
      document.querySelectorAll('.theme-card').forEach((card) => {
        const isSelected = card.dataset.themeId === themeId;
        card.classList.toggle('theme-card--selected', isSelected);
        card.setAttribute('aria-checked', isSelected);
        card.setAttribute('tabindex', isSelected ? '0' : '-1');
      });

      // Trigger selection callback
      this.onThemeSelect(themeId, theme);

      // Emit custom event
      const event = new CustomEvent('theme-selected', {
        detail: { themeId, theme },
      });
      document.dispatchEvent(event);
    } catch (error) {
      console.error('ThemePicker: Failed to select theme:', error);
    }
  }

  /**
   * Get the currently selected theme.
   * @returns {Object} Current theme definition
   */
  getCurrentTheme() {
    return this.registry.getTheme(this.currentTheme);
  }

  /**
   * Get the current theme ID.
   * @returns {string} Current theme ID
   */
  getCurrentThemeId() {
    return this.currentTheme;
  }

  /**
   * Refresh the theme picker display.
   */
  refresh() {
    const container = document.querySelector(this.container);
    if (container) {
      container.innerHTML = this._render();
      this._attachEventListeners();
    }
  }
}

/**
 * Create and initialize a theme picker.
 * @param {Object} options - Configuration options
 * @returns {ThemePicker} The theme picker instance
 */
export function createThemePicker(options = {}) {
  return new ThemePicker(options);
}

/**
 * Get all available themes.
 * @returns {Object[]} Array of theme definitions
 */
export function getAvailableThemes() {
  const registry = new ThemeRegistry();
  return registry.listAllThemes();
}

/**
 * Get a specific theme by ID.
 * @param {string} id - Theme identifier
 * @returns {Object} Theme definition
 */
export function getThemeById(id) {
  return getTheme(id);
}

export { ThemeRegistry, BUILTIN_THEMES };
export default ThemePicker;
