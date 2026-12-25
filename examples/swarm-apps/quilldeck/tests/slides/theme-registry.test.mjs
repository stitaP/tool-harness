/**
 * Unit tests for theme registry and theme system.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ThemeRegistry,
  getTheme,
  BUILTIN_THEMES,
} from '../../src/slides/theme-registry.mjs';

// Theme colour indices (copied from theme-types.ts for testing)
const ThemeColourIndex = {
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
  SECONDARY_ACCENT: 11,
};

// Test: ThemeRegistry class exists and can be instantiated
test('ThemeRegistry class exists and can be instantiated', () => {
  const registry = new ThemeRegistry();
  assert.ok(registry, 'ThemeRegistry should be instantiable');
  assert.ok(registry.getTheme, 'Should have getTheme method');
  assert.ok(
    registry.registerCustomTheme,
    'Should have registerCustomTheme method',
  );
  assert.ok(registry.applyThemeToSlide, 'Should have applyThemeToSlide method');
  assert.ok(
    registry.applyThemeToMaster,
    'Should have applyThemeToMaster method',
  );
});

// Test: getTheme('office') returns theme with 12 colours and 2 font families
test("getTheme('office') returns theme with 12 colours and 2 font families", () => {
  const theme = getTheme('office');

  assert.ok(theme, 'Theme should be returned');
  assert.equal(theme.id, 'office', 'Theme ID should be office');
  assert.equal(theme.name, 'Office', 'Theme name should be Office');
  assert.ok(Array.isArray(theme.colours), 'Colours should be an array');
  assert.equal(theme.colours.length, 12, 'Should have exactly 12 colours');
  assert.ok(theme.fonts, 'Should have fonts object');
  assert.ok(theme.fonts.heading, 'Should have heading font');
  assert.ok(theme.fonts.body, 'Should have body font');
  assert.equal(
    typeof theme.fonts.heading,
    'string',
    'Heading font should be string',
  );
  assert.equal(typeof theme.fonts.body, 'string', 'Body font should be string');
});

// Test: All four built-in themes load without error
test('All four built-in themes load without error', () => {
  const themeIds = ['office', 'modern', 'minimal', 'creative'];

  themeIds.forEach((id) => {
    const theme = getTheme(id);
    assert.ok(theme, `Theme ${id} should be loadable`);
    assert.equal(theme.id, id, `Theme ${id} should have correct id`);
    assert.equal(
      theme.colours.length,
      12,
      `Theme ${id} should have 12 colours`,
    );
  });
});

// Test: registerCustomTheme registers and persists custom theme
test("registerCustomTheme({id:'custom', colours:{...}, fonts:{...}}) persists and is retrievable", () => {
  const registry = new ThemeRegistry();

  const customTheme = {
    id: 'custom',
    name: 'Custom Theme',
    colours: [
      '#FF0000',
      '#FF1111',
      '#FF2222',
      '#FF3333',
      '#FF4444',
      '#FF5555',
      '#FF6666',
      '#FF7777',
      '#FF8888',
      '#FF9999',
      '#FFAAAA',
      '#FFBBBB',
    ],
    fonts: {
      heading: 'Arial',
      body: 'Arial',
    },
  };

  const registered = registry.registerCustomTheme(customTheme);

  assert.ok(registered, 'Custom theme should be registered');
  assert.equal(
    registered.id,
    'custom',
    'Registered theme should have correct id',
  );

  const retrieved = registry.getTheme('custom');
  assert.ok(retrieved, 'Custom theme should be retrievable');
  assert.deepEqual(
    retrieved.colours,
    customTheme.colours,
    'Colours should match',
  );
  assert.deepEqual(retrieved.fonts, customTheme.fonts, 'Fonts should match');
});

// Test: applyThemeToSlide updates slide.themeId and resolves shape fills/fonts from theme
test('applyThemeToSlide updates slide.themeId and resolves shape fills/fonts from theme', () => {
  const registry = new ThemeRegistry();

  const slide = {
    id: 'slide-1',
    layout: 'titleContent',
    shapes: [
      { id: 'shape-1', type: 'rect', fill: 'theme:0', stroke: 'theme:1' },
      { id: 'shape-2', type: 'ellipse', fill: '#FF0000', stroke: 'theme:2' },
    ],
    placeholders: [],
  };

  const updated = registry.applyThemeToSlide(slide, 'office');

  assert.equal(updated.themeId, 'office', 'Slide should have themeId set');
  assert.ok(updated._theme, 'Slide should have _theme reference');
  assert.equal(
    updated.shapes[0].fill,
    '#2E3A59',
    'Shape fill should be resolved from theme colour 0',
  );
  assert.equal(
    updated.shapes[0].stroke,
    '#4B5563',
    'Shape stroke should be resolved from theme colour 1',
  );
  assert.equal(
    updated.shapes[1].fill,
    '#FF0000',
    'Non-theme fill should remain unchanged',
  );
  assert.equal(
    updated.shapes[1].stroke,
    '#6B7280',
    'Shape stroke should be resolved from theme colour 2',
  );
});

// Test: applyThemeToMaster applies theme to master
test('applyThemeToMaster applies theme to master', () => {
  const registry = new ThemeRegistry();

  const master = {
    id: 'master-1',
    name: 'Default Master',
  };

  const updated = registry.applyThemeToMaster(master, 'modern');

  assert.equal(updated.themeId, 'modern', 'Master should have themeId set');
  assert.ok(updated._theme, 'Master should have _theme reference');
});

// Test: getTheme throws for unknown theme
test('getTheme throws for unknown theme', () => {
  assert.throws(
    () => getTheme('nonexistent'),
    /Unknown theme "nonexistent"/,
    'Should throw error for unknown theme',
  );
});

// Test: getTheme throws for empty string
test('getTheme throws for empty string', () => {
  assert.throws(
    () => getTheme(''),
    /Theme ID must be a non-empty string/,
    'Should throw error for empty theme ID',
  );
});

// Test: registerCustomTheme validates required fields
test('registerCustomTheme validates required fields', () => {
  const registry = new ThemeRegistry();

  // Missing id
  assert.throws(
    () =>
      registry.registerCustomTheme({
        name: 'Test',
        colours: [],
        fonts: { heading: 'A', body: 'B' },
      }),
    /Theme must have a valid id/,
    'Should throw for missing id',
  );

  // Missing name
  assert.throws(
    () =>
      registry.registerCustomTheme({
        id: 'test',
        colours: [],
        fonts: { heading: 'A', body: 'B' },
      }),
    /Theme must have a valid name/,
    'Should throw for missing name',
  );

  // Wrong colour count
  assert.throws(
    () =>
      registry.registerCustomTheme({
        id: 'test',
        name: 'Test',
        colours: ['#111'],
        fonts: { heading: 'A', body: 'B' },
      }),
    /Theme must have 12 colours/,
    'Should throw for wrong colour count',
  );

  // Missing fonts
  assert.throws(
    () =>
      registry.registerCustomTheme({
        id: 'test',
        name: 'Test',
        colours: Array(12).fill('#000'),
        fonts: {},
      }),
    /Theme fonts must have heading and body/,
    'Should throw for missing font fields',
  );
});

// Test: Theme colour indices are defined
test('Theme colour indices are defined', () => {
  assert.equal(ThemeColourIndex.PRIMARY_DARK, 0, 'PRIMARY_DARK should be 0');
  assert.equal(
    ThemeColourIndex.SECONDARY_DARK,
    1,
    'SECONDARY_DARK should be 1',
  );
  assert.equal(ThemeColourIndex.TERTIARY, 2, 'TERTIARY should be 2');
  assert.equal(ThemeColourIndex.MUTED, 3, 'MUTED should be 3');
  assert.equal(ThemeColourIndex.LIGHT, 4, 'LIGHT should be 4');
  assert.equal(ThemeColourIndex.VERY_LIGHT, 5, 'VERY_LIGHT should be 5');
  assert.equal(ThemeColourIndex.WHITE, 6, 'WHITE should be 6');
  assert.equal(ThemeColourIndex.BACKGROUND, 7, 'BACKGROUND should be 7');
  assert.equal(
    ThemeColourIndex.SUBTLE_BACKGROUND,
    8,
    'SUBTLE_BACKGROUND should be 8',
  );
  assert.equal(ThemeColourIndex.DEEP_ACCENT, 9, 'DEEP_ACCENT should be 9');
  assert.equal(ThemeColourIndex.ACCENT, 10, 'ACCENT should be 10');
  assert.equal(
    ThemeColourIndex.SECONDARY_ACCENT,
    11,
    'SECONDARY_ACCENT should be 11',
  );
});

// Test: Theme registry lists all themes
test('Theme registry lists all themes', () => {
  const registry = new ThemeRegistry();
  const themeIds = registry.listThemes();

  assert.ok(Array.isArray(themeIds), 'listThemes should return array');
  assert.equal(themeIds.length, 4, 'Should have 4 built-in themes');
  assert.ok(themeIds.includes('office'), 'Should include office theme');
  assert.ok(themeIds.includes('modern'), 'Should include modern theme');
  assert.ok(themeIds.includes('minimal'), 'Should include minimal theme');
  assert.ok(themeIds.includes('creative'), 'Should include creative theme');
});

// Test: BUILTIN_THEMES object contains all themes
test('BUILTIN_THEMES object contains all themes', () => {
  assert.ok(BUILTIN_THEMES, 'BUILTIN_THEMES should exist');
  assert.ok(BUILTIN_THEMES.office, 'Should have office theme');
  assert.ok(BUILTIN_THEMES.modern, 'Should have modern theme');
  assert.ok(BUILTIN_THEMES.minimal, 'Should have minimal theme');
  assert.ok(BUILTIN_THEMES.creative, 'Should have creative theme');
});

// Test: Theme colours are valid hex or named colours
test('Theme colours are valid hex or named colours', () => {
  const themeIds = ['office', 'modern', 'minimal', 'creative'];

  themeIds.forEach((id) => {
    const theme = getTheme(id);
    theme.colours.forEach((colour) => {
      // Check if colour is valid hex or named colour
      const isHex = /^#[0-9A-Fa-f]{6}$/.test(colour);
      const isNamed = /^[a-zA-Z]+$/.test(colour);
      assert.ok(
        isHex || isNamed,
        `Colour ${colour} in theme ${id} should be valid hex or named colour`,
      );
    });
  });
});

// Test: Theme fonts are non-empty strings
test('Theme fonts are non-empty strings', () => {
  const themeIds = ['office', 'modern', 'minimal', 'creative'];

  themeIds.forEach((id) => {
    const theme = getTheme(id);
    assert.ok(
      theme.fonts.heading.length > 0,
      `Heading font in ${id} should be non-empty`,
    );
    assert.ok(
      theme.fonts.body.length > 0,
      `Body font in ${id} should be non-empty`,
    );
  });
});

// Test: applyThemeToSlide works with slide that has no shapes
test('applyThemeToSlide works with slide that has no shapes', () => {
  const registry = new ThemeRegistry();

  const slide = {
    id: 'slide-1',
    layout: 'titleContent',
    placeholders: [],
  };

  const updated = registry.applyThemeToSlide(slide, 'minimal');

  assert.equal(updated.themeId, 'minimal', 'Slide should have themeId set');
  assert.ok(updated._theme, 'Slide should have _theme reference');
});

// Test: applyThemeToSlide works with slide that has empty shapes array
test('applyThemeToSlide works with slide that has empty shapes array', () => {
  const registry = new ThemeRegistry();

  const slide = {
    id: 'slide-1',
    layout: 'titleContent',
    shapes: [],
    placeholders: [],
  };

  const updated = registry.applyThemeToSlide(slide, 'creative');

  assert.equal(updated.themeId, 'creative', 'Slide should have themeId set');
  assert.ok(updated._theme, 'Slide should have _theme reference');
});
