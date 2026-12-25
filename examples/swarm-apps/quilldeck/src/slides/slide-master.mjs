/**
 * SlideMaster class for QuillDeck slide editor.
 * Manages background, placeholders, and layouts with theme integration.
 */

import { LayoutType, PlaceholderType } from './model.mjs';
import { ThemeRegistry, getTheme, applyThemeToMaster } from './theme-registry.mjs';

/**
 * Master placeholder types.
 * @enum {string}
 */
const MasterPlaceholderType = {
  title: 'title',
  subtitle: 'subtitle',
  body: 'body',
  footer: 'footer',
  date: 'date',
  slideNumber: 'slideNumber'
};

/**
 * Default master layouts with placeholder definitions.
 * Each layout defines placeholder positions and types.
 */
const DEFAULT_MASTER_LAYOUTS = {
  [LayoutType.title]: {
    id: 'title',
    name: 'Title Slide',
    placeholderTypes: [MasterPlaceholderType.title, MasterPlaceholderType.subtitle],
    placeholders: [
      { id: 'title-1', type: MasterPlaceholderType.title, x: 0.1, y: 0.3, width: 0.8, height: 0.15, fontFamily: 'heading', fontSize: 44 },
      { id: 'subtitle-1', type: MasterPlaceholderType.subtitle, x: 0.1, y: 0.5, width: 0.8, height: 0.1, fontFamily: 'body', fontSize: 24 }
    ]
  },
  [LayoutType.titleContent]: {
    id: 'titleContent',
    name: 'Title and Content',
    placeholderTypes: [MasterPlaceholderType.title, MasterPlaceholderType.body],
    placeholders: [
      { id: 'title-1', type: MasterPlaceholderType.title, x: 0.1, y: 0.05, width: 0.8, height: 0.12, fontFamily: 'heading', fontSize: 36 },
      { id: 'body-1', type: MasterPlaceholderType.body, x: 0.1, y: 0.25, width: 0.8, height: 0.65, fontFamily: 'body', fontSize: 18 }
    ]
  },
  [LayoutType.twoColumn]: {
    id: 'twoColumn',
    name: 'Two Columns',
    placeholderTypes: [MasterPlaceholderType.title, MasterPlaceholderType.body, MasterPlaceholderType.body],
    placeholders: [
      { id: 'title-1', type: MasterPlaceholderType.title, x: 0.1, y: 0.05, width: 0.8, height: 0.1, fontFamily: 'heading', fontSize: 32 },
      { id: 'body-1', type: MasterPlaceholderType.body, x: 0.1, y: 0.2, width: 0.45, height: 0.7, fontFamily: 'body', fontSize: 16 },
      { id: 'body-2', type: MasterPlaceholderType.body, x: 0.5, y: 0.2, width: 0.45, height: 0.7, fontFamily: 'body', fontSize: 16 }
    ]
  },
  [LayoutType.section]: {
    id: 'section',
    name: 'Section Header',
    placeholderTypes: [MasterPlaceholderType.title, MasterPlaceholderType.body, MasterPlaceholderType.footer],
    placeholders: [
      { id: 'title-1', type: MasterPlaceholderType.title, x: 0.1, y: 0.1, width: 0.8, height: 0.15, fontFamily: 'heading', fontSize: 36 },
      { id: 'body-1', type: MasterPlaceholderType.body, x: 0.1, y: 0.3, width: 0.8, height: 0.5, fontFamily: 'body', fontSize: 18 },
      { id: 'footer-1', type: MasterPlaceholderType.footer, x: 0.1, y: 0.85, width: 0.8, height: 0.08, fontFamily: 'body', fontSize: 12 }
    ]
  },
  [LayoutType.blank]: {
    id: 'blank',
    name: 'Blank',
    placeholderTypes: [],
    placeholders: []
  }
};

/**
 * Default background configuration.
 */
const DEFAULT_BACKGROUND = {
  type: 'solid',
  color: '#FFFFFF'
};

/**
 * SlideMaster class manages slide master configurations.
 * Controls background, placeholders, and layouts with theme integration.
 */
export class SlideMaster {
  /**
   * Create a new SlideMaster.
   * @param {Object} options - Master configuration options
   * @param {string} options.id - Unique master identifier
   * @param {string} options.name - Master display name
   * @param {Object} options.background - Background configuration
   * @param {string} options.themeId - Theme identifier
   * @param {Array} options.layouts - Layout definitions
   */
  constructor(options = {}) {
    this.id = options.id || `master-${Date.now()}`;
    this.name = options.name || 'Default Master';
    this.background = options.background || { ...DEFAULT_BACKGROUND };
    this.themeId = options.themeId || null;
    this._theme = null;
    this.layouts = options.layouts ? this._cloneLayouts(options.layouts) : this._createDefaultLayouts();
    this.fonts = null;
  }

  /**
   * Create default layouts from predefined configurations.
   * @private
   * @returns {Array} Array of layout objects
   */
  _createDefaultLayouts() {
    return Object.values(DEFAULT_MASTER_LAYOUTS).map(layoutDef => ({
      id: layoutDef.id,
      name: layoutDef.name,
      placeholderTypes: [...layoutDef.placeholderTypes],
      placeholders: layoutDef.placeholders.map(p => ({ ...p }))
    }));
  }

  /**
   * Clone layouts array.
   * @private
   * @param {Array} layouts - Layouts to clone
   * @returns {Array} Cloned layouts
   */
  _cloneLayouts(layouts) {
    return layouts.map(layout => ({
      id: layout.id,
      name: layout.name,
      placeholderTypes: layout.placeholderTypes ? [...layout.placeholderTypes] : [],
      placeholders: layout.placeholders ? layout.placeholders.map(p => ({ ...p })) : [],
      background: layout.background ? { ...layout.background } : undefined
    }));
  }

  /**
   * Get a layout by its ID.
   * @param {string} layoutId - Layout identifier
   * @returns {Object|undefined} Layout definition or undefined if not found
   */
  getLayout(layoutId) {
    return this.layouts.find(layout => layout.id === layoutId);
  }

  /**
   * Get layout by LayoutType.
   * @param {string} layoutType - LayoutType value (title, titleContent, etc.)
   * @returns {Object|undefined} Layout definition or undefined if not found
   */
  getLayoutByType(layoutType) {
    const layoutDef = DEFAULT_MASTER_LAYOUTS[layoutType];
    if (!layoutDef) return undefined;
    return this.getLayout(layoutDef.id);
  }

  /**
   * Get placeholder by type from a specific layout.
   * @param {string} layoutId - Layout identifier
   * @param {string} placeholderType - Placeholder type
   * @returns {Object|undefined} Placeholder definition or undefined if not found
   */
  getPlaceholder(layoutId, placeholderType) {
    const layout = this.getLayout(layoutId);
    if (!layout) return undefined;
    return layout.placeholders.find(p => p.type === placeholderType);
  }

  /**
   * Get all placeholders of a specific type from a layout.
   * @param {string} layoutId - Layout identifier
   * @param {string} placeholderType - Placeholder type
   * @returns {Array} Array of placeholder definitions
   */
  getPlaceholdersByType(layoutId, placeholderType) {
    const layout = this.getLayout(layoutId);
    if (!layout) return [];
    return layout.placeholders.filter(p => p.type === placeholderType);
  }

  /**
   * Apply a theme to this master.
   * Updates background color and font families from the theme.
   * @param {string} themeId - Theme identifier
   * @param {ThemeRegistry} registry - Theme registry instance
   * @returns {SlideMaster} This master for chaining
   */
  applyTheme(themeId, registry = new ThemeRegistry()) {
    const theme = registry.getTheme(themeId);
    this.themeId = themeId;
    this._theme = theme;
    
    // Update fonts from theme
    this.fonts = {
      heading: theme.fonts.heading,
      body: theme.fonts.body
    };
    
    // Update background color from theme (use BACKGROUND colour index)
    if (this.background.type === 'solid') {
      this.background.color = theme.colours[7]; // BACKGROUND colour
    }
    
    return this;
  }

  /**
   * Resolve placeholder positions for a slide based on master layout.
   * @param {string} layoutId - Layout identifier
   * @returns {Array} Array of placeholder objects with resolved positions
   */
  resolvePlaceholders(layoutId) {
    const layout = this.getLayout(layoutId);
    if (!layout) return [];
    
    return layout.placeholders.map(p => ({
      id: p.id,
      type: p.type,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      fontFamily: p.fontFamily || this.fonts?.body || 'Arial',
      fontSize: p.fontSize || 16
    }));
  }

  /**
   * Apply master to a slide.
   * Resolves placeholder positions and applies theme formatting.
   * @param {Object} slide - Slide object to apply master to
   * @returns {Object} The slide with master applied
   */
  applyToSlide(slide) {
    const layoutId = slide.layoutId || slide.layout;
    const layout = this.getLayout(layoutId);
    
    if (layout) {
      // Resolve placeholder positions from master layout
      slide.placeholders = this.resolvePlaceholders(layoutId);
      
      // Apply theme if master has one
      if (this._theme && !slide._theme) {
        slide._theme = this._theme;
        slide.themeId = this.themeId;
      }
      
      // Apply background from master
      if (this.background && !slide.background) {
        slide.background = { ...this.background };
      }
    }
    
    return slide;
  }

  /**
   * Convert master to JSON-serializable object.
   * @returns {Object} JSON representation
   */
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      background: this.background,
      themeId: this.themeId,
      fonts: this.fonts,
      layouts: this.layouts
    };
  }

  /**
   * Create SlideMaster from JSON data.
   * @param {Object} data - JSON data
   * @returns {SlideMaster} New SlideMaster instance
   */
  static fromJSON(data) {
    const master = new SlideMaster({
      id: data.id,
      name: data.name,
      background: data.background,
      themeId: data.themeId,
      layouts: data.layouts
    });
    
    if (data.fonts) {
      master.fonts = data.fonts;
    }
    
    if (data._theme) {
      master._theme = data._theme;
    }
    
    return master;
  }
}

/**
 * Create a default slide master with 5 layouts.
 * @param {Object} options - Optional configuration
 * @returns {SlideMaster} Default master instance
 */
export function createDefaultMaster(options = {}) {
  return new SlideMaster({
    name: 'Default Master',
    ...options
  });
}

export default SlideMaster;