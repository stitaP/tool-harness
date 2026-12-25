// Unit tests for design tokens (US0038)
// Tests color contrast ratios, token values, and WCAG 2.1 AA compliance

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import jsTokens, { colorPrimary, colorBg } from '../../src/ui/tokens.js';

test('JavaScript tokens expose the same primary colors as the CSS tokens', () => {
  assert.equal(jsTokens.colors.primary, colorPrimary);
  assert.equal(jsTokens.colors.bg, colorBg);
});

// Read the tokens.css file and extract values
const fs = await import('node:fs');
const path = await import('node:path');

const tokensPath = path.join(import.meta.dirname, '../../src/ui/tokens.css');
const tokensContent = fs.readFileSync(tokensPath, 'utf-8');

/**
 * Parse CSS custom properties from :root
 */
function parseTokens(cssContent) {
  const tokens = {};
  const rootMatch = cssContent.match(/:root\s*\{([^}]+)\}/s);
  if (rootMatch) {
    const properties = rootMatch[1].match(/--[a-zA-Z0-9-]+:\s*[^;]+;/g);
    if (properties) {
      for (const prop of properties) {
        const [name, value] = prop.split(':').map(s => s.trim());
        tokens[name] = value.replace(/;$/, '');
      }
    }
  }
  return tokens;
}

/**
 * Calculate relative luminance of a color
 * Based on WCAG 2.1 formula
 */
function relativeLuminance(color) {
  // Parse hex color
  const hex = color.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  
  // Apply sRGB to linear RGB conversion
  const rLin = r <= 0.03928 ? r / 12.92 : Math.pow((r + 0.055) / 1.055, 2.4);
  const gLin = g <= 0.03928 ? g / 12.92 : Math.pow((g + 0.055) / 1.055, 2.4);
  const bLin = b <= 0.03928 ? b / 12.92 : Math.pow((b + 0.055) / 1.055, 2.4);
  
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

/**
 * Calculate contrast ratio between two colors
 */
function contrastRatio(color1, color2) {
  const lum1 = relativeLuminance(color1);
  const lum2 = relativeLuminance(color2);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Check if a color is a light color (for determining which text color to use)
 */
function isLightColor(color) {
  return relativeLuminance(color) > 0.5;
}

const tokens = parseTokens(tokensContent);

test('tokens.css defines all required color tokens', () => {
  // Core colors
  assert.ok(tokens['--color-primary'], '--color-primary must be defined');
  assert.ok(tokens['--color-bg'], '--color-bg must be defined');
  assert.ok(tokens['--color-fg'], '--color-fg must be defined');
  
  // Status colors
  assert.ok(tokens['--color-success'], '--color-success must be defined');
  assert.ok(tokens['--color-warning'], '--color-warning must be defined');
  assert.ok(tokens['--color-error'], '--color-error must be defined');
  
  // Border colors
  assert.ok(tokens['--color-border'], '--color-border must be defined');
});

test('tokens.css defines all required typography tokens', () => {
  // Font family
  assert.ok(tokens['--font-family'], '--font-family must be defined');
  
  // Font sizes
  assert.ok(tokens['--font-size-xs'], '--font-size-xs must be defined');
  assert.ok(tokens['--font-size-sm'], '--font-size-sm must be defined');
  assert.ok(tokens['--font-size-base'], '--font-size-base must be defined');
  assert.ok(tokens['--font-size-lg'], '--font-size-lg must be defined');
  assert.ok(tokens['--font-size-xl'], '--font-size-xl must be defined');
  assert.ok(tokens['--font-size-2xl'], '--font-size-2xl must be defined');
  assert.ok(tokens['--font-size-3xl'], '--font-size-3xl must be defined');
  assert.ok(tokens['--font-size-4xl'], '--font-size-4xl must be defined');
  
  // Font weights
  assert.ok(tokens['--font-weight-regular'], '--font-weight-regular must be defined');
  assert.ok(tokens['--font-weight-medium'], '--font-weight-medium must be defined');
  assert.ok(tokens['--font-weight-semibold'], '--font-weight-semibold must be defined');
  assert.ok(tokens['--font-weight-bold'], '--font-weight-bold must be defined');
});

test('tokens.css defines all required spacing tokens', () => {
  for (let i = 1; i <= 12; i++) {
    assert.ok(tokens[`--space-${i}`], `--space-${i} must be defined`);
  }
});

test('tokens.css defines all required border radius tokens', () => {
  assert.ok(tokens['--radius-xs'], '--radius-xs must be defined');
  assert.ok(tokens['--radius-sm'], '--radius-sm must be defined');
  assert.ok(tokens['--radius-md'], '--radius-md must be defined');
  assert.ok(tokens['--radius-lg'], '--radius-lg must be defined');
  assert.ok(tokens['--radius-xl'], '--radius-xl must be defined');
  assert.ok(tokens['--radius-full'], '--radius-full must be defined');
});

test('tokens.css defines all required shadow tokens', () => {
  assert.ok(tokens['--shadow-sm'], '--shadow-sm must be defined');
  assert.ok(tokens['--shadow-md'], '--shadow-md must be defined');
  assert.ok(tokens['--shadow-lg'], '--shadow-lg must be defined');
  assert.ok(tokens['--shadow-xl'], '--shadow-xl must be defined');
  assert.ok(tokens['--shadow-2xl'], '--shadow-2xl must be defined');
});

test('primary color meets WCAG 2.1 AA contrast with background', () => {
  const primary = tokens['--color-primary'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${primary}`, `#${bg}`);
  assert.ok(ratio >= 4.5, `Primary color contrast ratio ${ratio.toFixed(2)}:1 must be >= 4.5:1 for WCAG AA`);
});

test('foreground color meets WCAG 2.1 AA contrast with background', () => {
  const fg = tokens['--color-fg'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${fg}`, `#${bg}`);
  assert.ok(ratio >= 4.5, `Foreground color contrast ratio ${ratio.toFixed(2)}:1 must be >= 4.5:1 for WCAG AA`);
});

test('error color meets WCAG 2.1 AA contrast with background', () => {
  const error = tokens['--color-error'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${error}`, `#${bg}`);
  assert.ok(ratio >= 4.5, `Error color contrast ratio ${ratio.toFixed(2)}:1 must be >= 4.5:1 for WCAG AA`);
});

test('success color meets WCAG 2.1 AA contrast with background', () => {
  const success = tokens['--color-success'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${success}`, `#${bg}`);
  assert.ok(ratio >= 4.5, `Success color contrast ratio ${ratio.toFixed(2)}:1 must be >= 4.5:1 for WCAG AA`);
});

test('warning color meets WCAG 2.1 AA contrast with background', () => {
  const warning = tokens['--color-warning'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${warning}`, `#${bg}`);
  assert.ok(ratio >= 4.5, `Warning color contrast ratio ${ratio.toFixed(2)}:1 must be >= 4.5:1 for WCAG AA`);
});

test('primary color on white background has sufficient contrast for large text', () => {
  const primary = tokens['--color-primary'].replace('#', '');
  const bg = tokens['--color-bg'].replace('#', '');
  const ratio = contrastRatio(`#${primary}`, `#${bg}`);
  // Large text requires 3:1 contrast
  assert.ok(ratio >= 3, `Primary color contrast ratio ${ratio.toFixed(2)}:1 must be >= 3:1 for large text`);
});

test('no forbidden color values from Material, Fluent, or Bootstrap', () => {
  // Material Design primary colors
  const materialBlues = ['#1976d2', '#2196f3', '#03a9f4', '#03bcd4', '#00bcd4', '#009688', '#4CAF50', '#8bc34a', '#cddc39', '#ffeb3b', '#ffc107', '#ff9800', '#ff5722', '#f44336', '#e91e63', '#9c27b0', '#673ab7'];
  
  // Fluent Design colors
  const fluentBlues = ['#0078d4', '#3792ff', '#70ad56', '#00be00', '#00b7f0', '#0070c0'];
  
  // Bootstrap primary colors
  const bootstrapBlues = ['#007bff', '#0d6efd', '#0d5aed'];
  
  const primary = tokens['--color-primary'].toLowerCase();
  
  for (const forbidden of [...materialBlues, ...fluentBlues, ...bootstrapBlues]) {
    assert.notEqual(primary, forbidden.toLowerCase(), `Primary color must not match forbidden color ${forbidden}`);
  }
});

test('spacing tokens follow consistent scale', () => {
  // Check that spacing values increase monotonically
  const values = [];
  for (let i = 1; i <= 12; i++) {
    const val = tokens[`--space-${i}`];
    // Parse rem value
    const num = parseFloat(val);
    values.push(num);
  }
  
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] > values[i-1], `Spacing scale must increase: --space-${i+1} (${values[i]}) must be greater than --space-${i} (${values[i-1]})`);
  }
});

test('font sizes follow consistent scale', () => {
  // Check that font sizes increase monotonically
  const sizes = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl'];
  const values = sizes.map(s => parseFloat(tokens[`--font-size-${s}`]));
  
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] > values[i-1], `Font size scale must increase: --font-size-${sizes[i]} (${values[i]}) must be greater than --font-size-${sizes[i-1]} (${values[i-1]})`);
  }
});

test('border radius tokens follow consistent scale', () => {
  const radii = ['xs', 'sm', 'md', 'lg', 'xl'];
  const values = radii.map(r => parseFloat(tokens[`--radius-${r}`]));
  
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] >= values[i-1], `Border radius scale must be non-decreasing`);
  }
});

test('all tokens are valid CSS values', () => {
  // Create a JSDOM to validate CSS
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>');
  const { window } = dom;
  
  for (const [name, value] of Object.entries(tokens)) {
    // Set the CSS variable and check it's valid
    window.document.documentElement.style.setProperty(name, value);
    const computed = window.getComputedStyle(window.document.documentElement).getPropertyValue(name);
    assert.equal(computed.trim(), value.trim(), `Token ${name} must be a valid CSS value`);
  }
});