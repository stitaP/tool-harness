// US0416: .pptx theme import adapter
// Reads theme1.xml from .pptx files and registers matching QuillDeck theme

import JSZip from 'jszip';
import { registerCustomTheme } from './theme-registry.mjs';

// OOXML namespace constants
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/**
 * Parse theme1.xml and extract theme definition
 * @param {string} xml - theme1.xml content
 * @returns {Object|null} Theme definition or null if parsing fails
 */
export function parseThemeXml(xml) {
  try {
    // Check if this is a valid theme XML
    if (!xml || typeof xml !== 'string' || !xml.includes('<a:theme')) {
      return null;
    }
    
    // Extract theme name
    const nameMatch = xml.match(/name="([^"]*)"/);
    const themeName = nameMatch ? nameMatch[1] : 'Imported Theme';
    
    // Extract colour scheme
    const colours = parseColourScheme(xml);
    
    // Extract font scheme
    const fonts = parseFontScheme(xml);
    
    if (!colours || colours.length !== 12) {
      console.warn('theme1.xml: missing or invalid colour scheme, using defaults');
      return null;
    }
    
    if (!fonts || !fonts.heading || !fonts.body) {
      console.warn('theme1.xml: missing or invalid font scheme, using defaults');
      fonts = { heading: 'Calibri', body: 'Calibri' };
    }
    
    // Generate a unique theme ID
    const themeId = `imported_${themeName.toLowerCase().replace(/\s+/g, '_')}`;
    
    return {
      id: themeId,
      name: themeName,
      colours: colours,
      fonts: fonts
    };
  } catch (error) {
    console.warn(`theme1.xml: parsing error - ${error.message}`);
    return null;
  }
}

/**
 * Parse colour scheme from theme1.xml
 * @param {string} xml - theme1.xml content
 * @returns {string[]|null} Array of 12 hex colours or null
 */
function parseColourScheme(xml) {
  // First, try to get all colours from custom qd:allColours attribute (for round-trip)
  const allColoursMatch = xml.match(/qd:allColours[^>]*val="([^"]*)"/);
  if (allColoursMatch) {
    const colourValues = allColoursMatch[1].split(',');
    if (colourValues.length === 12) {
      return colourValues.map(c => `#${c.toUpperCase()}`);
    }
  }
  
  // Fall back to parsing standard OOXML colour elements
  const colours = [];
  
  // Map OOXML colour elements to QuillDeck colour indices
  const colourMapping = {
    dk1: 0,
    lt1: 5,
    accent1: 9,
    accent2: 10,
    accent3: 2,
    accent4: 3,
    accent5: 11,
    accent6: 1
  };
  
  // Initialize with defaults
  for (let i = 0; i < 12; i++) {
    colours[i] = '#FFFFFF';
  }
  
  // Parse each colour
  for (const [ooxmlKey, qdIndex] of Object.entries(colourMapping)) {
    const regex = new RegExp(`<a:${ooxmlKey}>\\s*<a:srgbClr val="([0-9A-Fa-f]{6})"`);
    const match = xml.match(regex);
    if (match) {
      colours[qdIndex] = `#${match[1].toUpperCase()}`;
    }
  }
  
  // Fill in any missing colours with defaults
  // PRIMARY_DARK, SECONDARY_DARK, TERTIARY, MUTED, VERY_LIGHT, WHITE, BACKGROUND, SUBTLE_BACKGROUND, DEEP_ACCENT, SECONDARY_ACCENT
  const defaults = {
    0: '#2E3A59',  // PRIMARY_DARK
    1: '#4B5563',  // SECONDARY_DARK
    2: '#6B7280',  // TERTIARY
    3: '#9CA3AF',  // MUTED
    4: '#D1D5DB',  // LIGHT
    5: '#E5E7EB',  // VERY_LIGHT
    6: '#FFFFFF',  // WHITE
    7: '#F3F4F6',  // BACKGROUND
    8: '#F9FAFB',  // SUBTLE_BACKGROUND
    9: '#1F2937',  // DEEP_ACCENT
    10: '#3B82F6', // ACCENT
    11: '#10B981'  // SECONDARY_ACCENT
  };
  
  for (let i = 0; i < 12; i++) {
    if (colours[i] === '#FFFFFF') {
      colours[i] = defaults[i];
    }
  }
  
  return colours;
}

/**
 * Parse font scheme from theme1.xml
 * @param {string} xml - theme1.xml content
 * @returns {Object} Font pair with heading and body
 */
function parseFontScheme(xml) {
  const fonts = { heading: 'Calibri', body: 'Calibri' };
  
  // Parse major font (heading)
  const majorFontMatch = xml.match(/<a:majorFont[^>]*>[\s\S]*?<a:latin[^>]*typeface="([^"]*)"/);
  if (majorFontMatch) {
    fonts.heading = majorFontMatch[1];
  }
  
  // Parse minor font (body)
  const minorFontMatch = xml.match(/<a:minorFont[^>]*>[\s\S]*?<a:latin[^>]*typeface="([^"]*)"/);
  if (minorFontMatch) {
    fonts.body = minorFontMatch[1];
  }
  
  return fonts;
}

/**
 * Import theme from a .pptx buffer
 * @param {Buffer} buffer - Buffer containing .pptx data
 * @returns {Promise<Object|null>} Theme definition or null if no theme found
 */
export async function importThemeFromPptx(buffer) {
  try {
    const zip = new JSZip();
    await zip.loadAsync(buffer);
    
    const themeFile = zip.file('ppt/theme/theme1.xml');
    if (!themeFile) {
      return null;
    }
    
    const xml = await themeFile.async('text');
    const themeDef = parseThemeXml(xml);
    
    if (themeDef) {
      // Register the imported theme
      registerCustomTheme(themeDef);
    }
    
    return themeDef;
  } catch (error) {
    console.warn(`Error importing theme from .pptx: ${error.message}`);
    return null;
  }
}

/**
 * Get theme ID from a .pptx file
 * @param {Buffer} buffer - Buffer containing .pptx data
 * @returns {Promise<string|null>} Theme ID or null if no theme
 */
export async function getThemeIdFromPptx(buffer) {
  const themeDef = await importThemeFromPptx(buffer);
  return themeDef ? themeDef.id : null;
}