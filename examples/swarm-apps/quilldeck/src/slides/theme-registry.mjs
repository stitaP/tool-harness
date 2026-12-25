/**
 * Theme Registry for QuillDeck slide editor.
 * Provides built-in themes, custom theme registration, and theme application.
 * Works in both Node.js (server) and browser (client) environments.
 */

/**
 * Theme definition structure
 * @typedef {Object} ThemeDefinition
 * @property {string} id - Unique theme identifier
 * @property {string} name - Display name for the theme
 * @property {string[]} colours - Array of 12 colour values (hex or named)
 * @property {Object} fonts - Font pair with heading and body
 * @property {string} fonts.heading - Heading font family
 * @property {string} fonts.body - Body font family
 */

/**
 * Built-in themes with 12-colour palettes and font pairs.
 * Each theme provides coordinated colours and fonts for professional appearance.
 */
const BUILTIN_THEMES = {
  office: {
    id: 'office',
    name: 'Office',
    colours: [
      '#2E3A59', // Primary dark
      '#4B5563', // Secondary dark
      '#6B7280', // Tertiary
      '#9CA3AF', // Light neutral
      '#D1D5DB', // Lighter neutral
      '#E5E7EB', // Very light
      '#FFFFFF', // White
      '#F3F4F6', // Background
      '#F9FAFB', // Subtle background
      '#1F2937', // Deep accent
      '#3B82F6', // Blue accent
      '#10B981', // Green accent
    ],
    fonts: {
      heading: 'Calibri',
      body: 'Calibri',
    },
  },
  modern: {
    id: 'modern',
    name: 'Modern',
    colours: [
      '#0F172A', // Primary dark blue
      '#1E293B', // Secondary dark
      '#334155', // Tertiary
      '#64748B', // Muted
      '#94A3B8', // Light
      '#CBD5E1', // Very light
      '#F1F5F9', // Background
      '#E0F2FE', // Light accent
      '#BAE6FD', // Subtle accent
      '#0EA5E9', // Bright blue
      '#8B5CF6', // Purple accent
      '#10B981', // Green accent
    ],
    fonts: {
      heading: 'Inter',
      body: 'Inter',
    },
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    colours: [
      '#000000', // Black
      '#333333', // Dark gray
      '#666666', // Medium gray
      '#999999', // Light gray
      '#CCCCCC', // Lighter gray
      '#E5E5E5', // Very light gray
      '#FFFFFF', // White
      '#F8F8F8', // Off-white
      '#F0F0F0', // Subtle background
      '#1A1A1A', // Deep accent
      '#333333', // Accent
      '#555555', // Secondary accent
    ],
    fonts: {
      heading: 'Helvetica Neue',
      body: 'Helvetica Neue',
    },
  },
  creative: {
    id: 'creative',
    name: 'Creative',
    colours: [
      '#7C3AED', // Purple primary
      '#A855F7', // Light purple
      '#C084FC', // Very light purple
      '#DDD6FE', // Pale lavender
      '#F5F3FF', // Soft background
      '#EDE9FE', // Subtle background
      '#FFFFFF', // White
      '#F9F5FF', // Very subtle
      '#EDE9FE', // Background variant
      '#8B5CF6', // Vibrant accent
      '#F59E0B', // Amber accent
      '#10B981', // Emerald accent
    ],
    fonts: {
      heading: 'Montserrat',
      body: 'Open Sans',
    },
  },
};

/**
 * ThemeRegistry manages themes for slide presentations.
 * Provides isomorphic functionality for both Node.js and browser environments.
 */
export class ThemeRegistry {
  constructor() {
    /** @type {Map<string, ThemeDefinition>} */
    this.themes = new Map();
    this._registerBuiltInThemes();
  }

  /**
   * Register all built-in themes
   * @private
   */
  _registerBuiltInThemes() {
    for (const [id, theme] of Object.entries(BUILTIN_THEMES)) {
      this.themes.set(id, theme);
    }
  }

  /**
   * Get a theme by its ID.
   * @param {string} id - Theme identifier
   * @returns {ThemeDefinition} The theme definition
   * @throws {Error} If theme is not found
   */
  getTheme(id) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new TypeError('Theme ID must be a non-empty string');
    }
    const theme = this.themes.get(id);
    if (!theme) {
      throw new Error(`Unknown theme "${id}"`);
    }
    return theme;
  }

  /**
   * Register a custom theme.
   * @param {ThemeDefinition} themeDef - Theme definition to register
   * @returns {ThemeDefinition} The registered theme
   */
  registerCustomTheme(themeDef) {
    if (!themeDef || typeof themeDef !== 'object') {
      throw new TypeError('Theme definition must be an object');
    }
    if (!themeDef.id || typeof themeDef.id !== 'string') {
      throw new TypeError('Theme must have a valid id');
    }
    if (!themeDef.name || typeof themeDef.name !== 'string') {
      throw new TypeError('Theme must have a valid name');
    }
    if (!Array.isArray(themeDef.colours) || themeDef.colours.length !== 12) {
      throw new TypeError('Theme must have 12 colours');
    }
    if (!themeDef.fonts || typeof themeDef.fonts !== 'object') {
      throw new TypeError('Theme must have fonts object');
    }
    if (!themeDef.fonts.heading || !themeDef.fonts.body) {
      throw new TypeError('Theme fonts must have heading and body');
    }

    this.themes.set(themeDef.id, themeDef);
    return themeDef;
  }

  /**
   * Apply a theme to a slide.
   * Updates slide.themeId and resolves shape fills/fonts from theme.
   * @param {Object} slide - Slide object to apply theme to
   * @param {string} themeId - Theme identifier
   * @returns {Object} The updated slide
   */
  applyThemeToSlide(slide, themeId) {
    const theme = this.getTheme(themeId);

    // Set the theme ID on the slide
    slide.themeId = themeId;

    // Apply theme colours to shapes if they use theme colours
    if (slide.shapes && Array.isArray(slide.shapes)) {
      slide.shapes.forEach((shape) => {
        // If shape fill is a theme colour reference, resolve it
        if (typeof shape.fill === 'string' && shape.fill.startsWith('theme:')) {
          const colourIndex = parseInt(shape.fill.replace('theme:', ''), 10);
          if (!isNaN(colourIndex) && colourIndex < 12) {
            shape.fill = theme.colours[colourIndex];
          }
        }
        // If shape stroke is a theme colour reference, resolve it
        if (
          typeof shape.stroke === 'string' &&
          shape.stroke.startsWith('theme:')
        ) {
          const colourIndex = parseInt(shape.stroke.replace('theme:', ''), 10);
          if (!isNaN(colourIndex) && colourIndex < 12) {
            shape.stroke = theme.colours[colourIndex];
          }
        }
      });
    }

    // Store theme reference for later use
    slide._theme = theme;

    return slide;
  }

  /**
   * Apply a theme to a slide master.
   * @param {Object} master - Master slide object to apply theme to
   * @param {string} themeId - Theme identifier
   * @returns {Object} The updated master
   */
  applyThemeToMaster(master, themeId) {
    const theme = this.getTheme(themeId);

    // Set the theme ID on the master
    master.themeId = themeId;

    // Store theme reference
    master._theme = theme;

    return master;
  }

  /**
   * List all available theme IDs.
   * @returns {string[]} Array of theme IDs
   */
  listThemes() {
    return [...this.themes.keys()];
  }

  /**
   * Get all theme definitions.
   * @returns {ThemeDefinition[]} Array of all themes
   */
  listAllThemes() {
    return [...this.themes.values()];
  }
}

/**
 * Default theme registry instance
 */
const registry = new ThemeRegistry();

/**
 * Get a theme by ID from the default registry.
 * @param {string} id - Theme identifier
 * @returns {ThemeDefinition} The theme
 */
export function getTheme(id) {
  return registry.getTheme(id);
}

/**
 * Register a custom theme in the default registry.
 * @param {ThemeDefinition} themeDef - Theme definition
 * @returns {ThemeDefinition} The registered theme
 */
export function registerCustomTheme(themeDef) {
  return registry.registerCustomTheme(themeDef);
}

/**
 * Apply a theme to a slide using the default registry.
 * @param {Object} slide - Slide to apply theme to
 * @param {string} themeId - Theme identifier
 * @returns {Object} The updated slide
 */
export function applyThemeToSlide(slide, themeId) {
  return registry.applyThemeToSlide(slide, themeId);
}

/**
 * Apply a theme to a master using the default registry.
 * @param {Object} master - Master to apply theme to
 * @param {string} themeId - Theme identifier
 * @returns {Object} The updated master
 */
export function applyThemeToMaster(master, themeId) {
  return registry.applyThemeToMaster(master, themeId);
}

export { BUILTIN_THEMES };
export default registry;
