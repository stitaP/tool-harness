/**
 * Master slide type definitions for QuillDeck slide editor.
 * Provides TypeScript interfaces for SlideMaster, MasterBackground, and MasterLayout.
 */

import { LayoutType, PlaceholderType } from './model.mjs';
import { ThemeDefinition, FontPair } from './theme-types';

/**
 * Master background configuration.
 * Can be solid color, gradient, or image.
 */
export interface MasterBackground {
  /** Background type: 'solid', 'gradient', or 'image' */
  type: 'solid' | 'gradient' | 'image';
  /** Solid color value (hex or named) */
  color?: string;
  /** Gradient configuration */
  gradient?: {
    /** Start color */
    start: string;
    /** End color */
    end: string;
    /** Angle in degrees */
    angle?: number;
  };
  /** Image configuration */
  image?: {
    /** Image URL or data URI */
    url: string;
    /** Image position */
    position?: 'cover' | 'contain' | 'fill';
    /** Transparency (0-1) */
    opacity?: number;
  };
}

/**
 * Placeholder definition for a master layout.
 */
export interface MasterPlaceholder {
  /** Unique placeholder identifier */
  id: string;
  /** Placeholder type */
  type: string;
  /** X position (0-1, normalized) */
  x: number;
  /** Y position (0-1, normalized) */
  y: number;
  /** Width (0-1, normalized) */
  width: number;
  /** Height (0-1, normalized) */
  height: number;
  /** Default font family */
  fontFamily?: string;
  /** Default font size */
  fontSize?: number;
  /** Default font colour from theme */
  fontColor?: string;
}

/**
 * Master layout definition.
 * Defines placeholder positions and types for a specific layout.
 */
export interface MasterLayout {
  /** Layout identifier */
  id: string;
  /** Layout name */
  name: string;
  /** Placeholder types included in this layout */
  placeholderTypes: string[];
  /** Placeholder definitions with positions */
  placeholders: MasterPlaceholder[];
  /** Background override for this layout */
  background?: MasterBackground;
}

/**
 * Slide master that controls layouts, backgrounds, and placeholders.
 */
export interface SlideMaster {
  /** Unique master identifier */
  id: string;
  /** Master name */
  name: string;
  /** Background configuration */
  background: MasterBackground;
  /** Theme ID applied to this master */
  themeId?: string;
  /** Resolved theme definition */
  _theme?: ThemeDefinition;
  /** Layout children */
  layouts: MasterLayout[];
  /** Default font pair from theme */
  fonts?: FontPair;
}

/**
 * Master placeholder types.
 */
export const MasterPlaceholderType = {
  title: 'title',
  subtitle: 'subtitle',
  body: 'body',
  footer: 'footer',
  date: 'date',
  slideNumber: 'slideNumber'
} as const;

export type MasterPlaceholderTypeId = (typeof MasterPlaceholderType)[keyof typeof MasterPlaceholderType];