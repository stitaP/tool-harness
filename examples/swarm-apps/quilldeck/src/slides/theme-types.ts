/**
 * Theme type definitions for QuillDeck slide editor.
 * Provides TypeScript interfaces for theme system.
 */

/**
 * Font pair definition for a theme.
 */
export interface FontPair {
  /** Heading font family name */
  heading: string;
  /** Body font family name */
  body: string;
}

/**
 * Theme definition with 12-colour palette and font pair.
 */
export interface ThemeDefinition {
  /** Unique theme identifier */
  id: string;
  /** Display name for the theme */
  name: string;
  /** Array of 12 colour values (hex codes or CSS colour names) */
  colours: string[];
  /** Font pair for headings and body text */
  fonts: FontPair;
}

/**
 * Theme ID type - valid theme identifiers.
 */
export type ThemeId = 'office' | 'modern' | 'minimal' | 'creative';

/**
 * Theme colour indices for consistent access.
 */
export const ThemeColourIndex = {
  PRIMARY_DARK: 0,
  SECONDARY_DARK: 1,
  TERTIARY: 2,
  MUTED: 3,
  LIGHT: 4,
  VERY_LIGHT: 5,
  WHITE: 6,
  BACKGROUND: 7,
  SUBTLE_BACKGROUND: 8,
  DEEP_ACCENT: 9,
  ACCENT: 10,
  SECONDARY_ACCENT: 11
} as const;

/**
 * Type for theme colour index values.
 */
export type ThemeColourIndexType = (typeof ThemeColourIndex)[keyof typeof ThemeColourIndex];

/**
 * Master slide theme application.
 */
export interface MasterTheme {
  /** Theme ID applied to master */
  themeId: string;
  /** Resolved theme definition */
  _theme?: ThemeDefinition;
}

/**
 * Slide theme application.
 */
export interface SlideTheme {
  /** Theme ID applied to slide */
  themeId: string;
  /** Resolved theme definition */
  _theme?: ThemeDefinition;
  /** Shapes with theme-coloured fills */
  shapes: Array<{
    id: string;
    type: string;
    fill: string;
    stroke: string;
  }>;
}

/**
 * Theme resolution result.
 */
export interface ThemeResolution {
  /** Resolved colour for given index */
  colour: string;
  /** Heading font family */
  headingFont: string;
  /** Body font family */
  bodyFont: string;
}