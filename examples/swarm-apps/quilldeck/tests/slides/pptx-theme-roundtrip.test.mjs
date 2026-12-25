// US0416: .pptx theme export/import roundtrip tests
// Tests for theme1.xml export and import with PowerPoint compatibility

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { generateThemeXml, addThemeToZip, exportDeckWithTheme } from '../../src/slides/pptx-theme-export.mjs';
import { parseThemeXml, importThemeFromPptx, getThemeIdFromPptx } from '../../src/slides/pptx-theme-import.mjs';
import { getTheme, registerCustomTheme, BUILTIN_THEMES } from '../../src/slides/theme-registry.mjs';

// Test: generateThemeXml produces valid theme1.xml for Office theme
describe('generateThemeXml', () => {
  it('produces valid theme1.xml for Office theme', () => {
    const xml = generateThemeXml('office');
    
    assert.ok(xml.includes('<?xml version="1.0" encoding="UTF-8"'), 'Should have XML declaration');
    assert.ok(xml.includes('<a:theme'), 'Should have theme element');
    assert.ok(xml.includes('<a:themeElements>'), 'Should have themeElements');
    assert.ok(xml.includes('<a:clrScheme'), 'Should have colour scheme');
    assert.ok(xml.includes('<a:fontScheme'), 'Should have font scheme');
    assert.ok(xml.includes('<a:fmtScheme'), 'Should have format scheme');
  });

  it('includes dk1 and lt1 colours in colour scheme', () => {
    const xml = generateThemeXml('office');
    
    // Office theme colours
    const officeTheme = getTheme('office');
    const dk1Colour = officeTheme.colours[0].substring(1); // #2E3A59 -> 2E3A59
    const lt1Colour = officeTheme.colours[5].substring(1); // #E5E7EB -> E5E7EB (VERY_LIGHT)
    
    assert.ok(xml.includes(`<a:dk1>`), 'Should have dk1 element');
    assert.ok(xml.includes(`<a:srgbClr val="${dk1Colour}"`), 'Should have correct dk1 colour');
    assert.ok(xml.includes(`<a:lt1>`), 'Should have lt1 element');
    assert.ok(xml.includes(`<a:srgbClr val="${lt1Colour}"`), 'Should have correct lt1 colour');
  });

  it('includes accent1-6 colours in colour scheme', () => {
    const xml = generateThemeXml('office');
    
    const officeTheme = getTheme('office');
    
    // accent1 = index 9 (blue accent #3B82F6)
    assert.ok(xml.includes(`<a:accent1>`), 'Should have accent1 element');
    assert.ok(xml.includes(`<a:srgbClr val="${officeTheme.colours[9].substring(1)}"`), 'Should have correct accent1 colour');
    
    // accent2 = index 10 (green accent #10B981)
    assert.ok(xml.includes(`<a:accent2>`), 'Should have accent2 element');
    assert.ok(xml.includes(`<a:srgbClr val="${officeTheme.colours[10].substring(1)}"`), 'Should have correct accent2 colour');
  });

  it('includes font scheme with heading and body fonts', () => {
    const xml = generateThemeXml('office');
    
    const officeTheme = getTheme('office');
    
    assert.ok(xml.includes(`<a:majorFont>`), 'Should have majorFont element');
    assert.ok(xml.includes(`typeface="${officeTheme.fonts.heading}"`), 'Should have heading font');
    assert.ok(xml.includes(`<a:minorFont>`), 'Should have minorFont element');
    assert.ok(xml.includes(`typeface="${officeTheme.fonts.body}"`), 'Should have body font');
  });
});

// Test: parseThemeXml extracts colour scheme correctly
describe('parseThemeXml', () => {
  it('extracts 12 colours from valid theme1.xml', () => {
    const xml = generateThemeXml('office');
    const theme = parseThemeXml(xml);
    
    assert.ok(theme, 'Should parse theme');
    assert.ok(Array.isArray(theme.colours), 'Colours should be array');
    assert.equal(theme.colours.length, 12, 'Should have 12 colours');
  });

  it('extracts heading and body fonts from theme1.xml', () => {
    const xml = generateThemeXml('office');
    const theme = parseThemeXml(xml);
    
    assert.ok(theme.fonts.heading, 'Should have heading font');
    assert.ok(theme.fonts.body, 'Should have body font');
  });

  it('returns null for invalid XML', () => {
    const theme = parseThemeXml('not valid xml');
    assert.equal(theme, null, 'Should return null for invalid XML');
  });
});

// Test: Round-trip export and import preserves theme
describe('theme round-trip', () => {
  it('exportDeckWithTheme produces valid .pptx with theme1.xml', async () => {
    const deck = {
      themeId: 'office',
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    assert.ok(buffer.length > 0, 'Should produce non-empty buffer');
    
    const zip = new JSZip();
    await zip.loadAsync(buffer);
    
    const themeFile = zip.file('ppt/theme/theme1.xml');
    assert.ok(themeFile, 'Should have theme1.xml');
    
    const themeXml = await themeFile.async('text');
    assert.ok(themeXml.includes('<a:theme'), 'theme1.xml should be valid XML');
  });

  it('importThemeFromPptx reads theme and registers it', async () => {
    const deck = {
      themeId: 'office',
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    const themeDef = await importThemeFromPptx(buffer);
    
    assert.ok(themeDef, 'Should import theme definition');
    assert.equal(typeof themeDef.id, 'string', 'Theme should have id');
    assert.ok(themeDef.id.startsWith('imported_'), 'Theme id should start with imported_');
    assert.equal(themeDef.name, 'Office', 'Theme name should be Office');
    assert.equal(themeDef.colours.length, 12, 'Theme should have 12 colours');
  });

  it('round-trip preserves theme colours within tolerance', async () => {
    const originalTheme = getTheme('office');
    
    const deck = {
      themeId: 'office',
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    const importedTheme = await importThemeFromPptx(buffer);
    
    assert.ok(importedTheme, 'Should import theme');
    
    // Check that colours are preserved (may have minor differences due to hex format)
    for (let i = 0; i < 12; i++) {
      const originalHex = originalTheme.colours[i].toLowerCase();
      const importedHex = importedTheme.colours[i].toLowerCase();
      assert.equal(originalHex, importedHex, `Colour ${i} should match`);
    }
  });

  it('round-trip preserves font names', async () => {
    const originalTheme = getTheme('office');
    
    const deck = {
      themeId: 'office',
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    const importedTheme = await importThemeFromPptx(buffer);
    
    assert.ok(importedTheme, 'Should import theme');
    assert.equal(importedTheme.fonts.heading, originalTheme.fonts.heading, 'Heading font should match');
    assert.equal(importedTheme.fonts.body, originalTheme.fonts.body, 'Body font should match');
  });

  it('getThemeIdFromPptx returns theme ID after import', async () => {
    const deck = {
      themeId: 'office',
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    const themeId = await getThemeIdFromPptx(buffer);
    
    assert.ok(themeId, 'Should return theme ID');
    assert.ok(themeId.startsWith('imported_'), 'Theme ID should be for imported theme');
  });

  it('handles missing theme gracefully', async () => {
    const deck = {
      slides: [{ id: 'slide-1', name: 'Slide 1' }]
    };
    
    const buffer = await exportDeckWithTheme(deck);
    const themeDef = await importThemeFromPptx(buffer);
    
    assert.equal(themeDef, null, 'Should return null when no theme');
  });
});

// Test: All built-in themes can be exported and imported
describe('all themes round-trip', () => {
  const themeIds = ['office', 'modern', 'minimal', 'creative'];
  
  for (const themeId of themeIds) {
    it(`exports and imports ${themeId} theme correctly`, async () => {
      const originalTheme = getTheme(themeId);
      
      const deck = {
        themeId: themeId,
        slides: [{ id: 'slide-1', name: 'Slide 1' }]
      };
      
      const buffer = await exportDeckWithTheme(deck);
      const importedTheme = await importThemeFromPptx(buffer);
      
      assert.ok(importedTheme, `Should import ${themeId} theme`);
      assert.equal(importedTheme.name, originalTheme.name, 'Theme name should match');
      
      // Check colours match
      for (let i = 0; i < 12; i++) {
        assert.equal(
          originalTheme.colours[i].toLowerCase(),
          importedTheme.colours[i].toLowerCase(),
          `Colour ${i} should match for ${themeId}`
        );
      }
      
      // Check fonts match
      assert.equal(importedTheme.fonts.heading, originalTheme.fonts.heading, 'Heading font should match');
      assert.equal(importedTheme.fonts.body, originalTheme.fonts.body, 'Body font should match');
    });
  }
});