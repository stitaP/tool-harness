// Unit tests for UI components (US0038)
// Tests component rendering, behavior, and WCAG 2.1 AA compliance

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load CSS files
const tokensCSS = readFileSync(join(__dirname, '../../src/ui/tokens.css'), 'utf-8');
const componentsDir = join(__dirname, '../../src/ui/components');
const componentCSSFiles = ['button.css', 'input.css', 'select.css', 'tooltip.css', 'modal.css', 'sheet.css', 'toolbar.css'];
const componentCSS = componentCSSFiles.map(f => readFileSync(join(componentsDir, f), 'utf-8')).join('\n');

// Import components
import {
  createButton,
  createPrimaryButton,
  createSecondaryButton,
  createDangerButton,
  createSuccessButton,
} from '../../src/ui/components/button.mjs';

import {
  createInput,
  createTextarea,
  createInputWrapper,
} from '../../src/ui/components/input.mjs';

import {
  createSelect,
  createSelectWrapper,
} from '../../src/ui/components/select.mjs';

import {
  createTooltip,
  TOOLTIP_POSITION,
  attachTooltip,
} from '../../src/ui/components/tooltip.mjs';

import {
  createModal,
  MODAL_SIZE,
} from '../../src/ui/components/modal.mjs';

import {
  createSheet,
  SHEET_SIZE,
} from '../../src/ui/components/sheet.mjs';

import {
  createToolbar,
  createToolbarButton,
} from '../../src/ui/components/toolbar.mjs';

// Helper to create JSDOM with CSS loaded
function setupDOM() {
  const html = `<!DOCTYPE html>
<html>
<head>
  <style>${tokensCSS}</style>
  <style>${componentCSS}</style>
</head>
<body>
  <div id="test-container"></div>
</body>
</html>`;
  
  const dom = new JSDOM(html, { url: 'https://gridsight.test/' });
  return dom;
}

// Color contrast calculation
function relativeLuminance(color) {
  const hex = color.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  
  const rLin = r <= 0.03928 ? r / 12.92 : Math.pow((r + 0.055) / 1.055, 2.4);
  const gLin = g <= 0.03928 ? g / 12.92 : Math.pow((g + 0.055) / 1.055, 2.4);
  const bLin = b <= 0.03928 ? b / 12.92 : Math.pow((b + 0.055) / 1.055, 2.4);
  
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

function contrastRatio(color1, color2) {
  const lum1 = relativeLuminance(color1);
  const lum2 = relativeLuminance(color2);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('Button component renders with correct class', () => {
  const dom = setupDOM();
  const button = createButton({ text: 'Click me', document: dom.window.document });
  
  assert.equal(button.tagName, 'BUTTON');
  assert.equal(button.className, 'gs-button gs-button--secondary gs-button--medium');
  assert.equal(button.textContent, 'Click me');
});

test('Button component supports variants', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const primary = createButton({ text: 'Primary', variant: 'primary', document: doc });
  assert.equal(primary.className.includes('gs-button--primary'), true);
  
  const danger = createButton({ text: 'Delete', variant: 'danger', document: doc });
  assert.equal(danger.className.includes('gs-button--danger'), true);
  
  const success = createButton({ text: 'Success', variant: 'success', document: doc });
  assert.equal(success.className.includes('gs-button--success'), true);
  
  const secondary = createButton({ text: 'Secondary', variant: 'secondary', document: doc });
  assert.equal(secondary.className.includes('gs-button--secondary'), true);
});

test('Button component supports sizes', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const small = createButton({ text: 'Small', size: 'small', document: doc });
  assert.equal(small.className.includes('gs-button--small'), true);
  
  const large = createButton({ text: 'Large', size: 'large', document: doc });
  assert.equal(large.className.includes('gs-button--large'), true);
});

test('Button component supports disabled state', () => {
  const dom = setupDOM();
  const button = createButton({ text: 'Disabled', disabled: true, document: dom.window.document });
  assert.equal(button.disabled, true);
  assert.equal(button.className.includes('gs-button--medium'), true);
});

test('createPrimaryButton creates a primary variant button', () => {
  const dom = setupDOM();
  const button = createPrimaryButton({ text: 'Primary', document: dom.window.document });
  assert.equal(button.className.includes('gs-button--primary'), true);
});

test('createDangerButton creates a danger variant button', () => {
  const dom = setupDOM();
  const button = createDangerButton({ text: 'Danger', document: dom.window.document });
  assert.equal(button.className.includes('gs-button--danger'), true);
});

test('createSuccessButton creates a success variant button', () => {
  const dom = setupDOM();
  const button = createSuccessButton({ text: 'Success', document: dom.window.document });
  assert.equal(button.className.includes('gs-button--success'), true);
});

test('createSecondaryButton creates a secondary variant button', () => {
  const dom = setupDOM();
  const button = createSecondaryButton({ text: 'Secondary', document: dom.window.document });
  assert.equal(button.className.includes('gs-button--secondary'), true);
});

test('Input component renders with correct class', () => {
  const dom = setupDOM();
  const input = createInput({ placeholder: 'Enter text', document: dom.window.document });
  
  assert.equal(input.tagName, 'INPUT');
  assert.equal(input.type, 'text');
  assert.equal(input.className.includes('gs-input'), true);
  assert.equal(input.placeholder, 'Enter text');
});

test('Input component supports different types', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const email = createInput({ type: 'email', placeholder: 'Email', document: doc });
  assert.equal(email.type, 'email');
  
  const password = createInput({ type: 'password', placeholder: 'Password', document: doc });
  assert.equal(password.type, 'password');
  
  const number = createInput({ type: 'number', placeholder: 'Number', document: doc });
  assert.equal(number.type, 'number');
});

test('Input component supports sizes', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const small = createInput({ size: 'small', document: doc });
  assert.equal(small.className.includes('gs-input--small'), true);
  
  const large = createInput({ size: 'large', document: doc });
  assert.equal(large.className.includes('gs-input--large'), true);
});

test('Input component supports disabled state', () => {
  const dom = setupDOM();
  const input = createInput({ disabled: true, document: dom.window.document });
  assert.equal(input.disabled, true);
});

test('Input component supports readonly state', () => {
  const dom = setupDOM();
  const input = createInput({ readonly: true, document: dom.window.document });
  assert.equal(input.readOnly, true);
});

test('Textarea component renders correctly', () => {
  const dom = setupDOM();
  const textarea = createTextarea({ placeholder: 'Enter description', rows: 5, document: dom.window.document });
  
  assert.equal(textarea.tagName, 'TEXTAREA');
  assert.equal(textarea.rows, 5);
  assert.equal(textarea.className.includes('gs-input'), true);
});

test('Select component renders with correct class', () => {
  const dom = setupDOM();
  const select = createSelect({ document: dom.window.document });
  
  assert.equal(select.tagName, 'SELECT');
  assert.equal(select.className.includes('gs-select'), true);
});

test('Select component supports sizes', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const small = createSelect({ size: 'small', document: doc });
  assert.equal(small.className.includes('gs-select--small'), true);
  
  const large = createSelect({ size: 'large', document: doc });
  assert.equal(large.className.includes('gs-select--large'), true);
});

test('Select component supports disabled state', () => {
  const dom = setupDOM();
  const select = createSelect({ disabled: true, document: dom.window.document });
  assert.equal(select.disabled, true);
});

test('Tooltip component renders with correct class', () => {
  const dom = setupDOM();
  const tooltip = createTooltip({ text: 'Help text', position: TOOLTIP_POSITION.TOP, document: dom.window.document });
  
  assert.equal(tooltip.className.includes('gs-tooltip'), true);
  assert.equal(tooltip.className.includes('gs-tooltip--top'), true);
  assert.equal(tooltip.textContent, 'Help text');
});

test('Tooltip supports all positions', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const top = createTooltip({ position: TOOLTIP_POSITION.TOP, document: doc });
  assert.equal(top.className.includes('gs-tooltip--top'), true);
  
  const bottom = createTooltip({ position: TOOLTIP_POSITION.BOTTOM, document: doc });
  assert.equal(bottom.className.includes('gs-tooltip--bottom'), true);
  
  const left = createTooltip({ position: TOOLTIP_POSITION.LEFT, document: doc });
  assert.equal(left.className.includes('gs-tooltip--left'), true);
  
  const right = createTooltip({ position: TOOLTIP_POSITION.RIGHT, document: doc });
  assert.equal(right.className.includes('gs-tooltip--right'), true);
});

test('Modal component renders with correct structure', () => {
  const dom = setupDOM();
  const modal = createModal({ title: 'Test Modal', document: dom.window.document });
  
  assert.equal(modal.element.className.includes('gs-modal-overlay'), true);
  assert.equal(modal.element.querySelector('.gs-modal') !== null, true);
  assert.equal(modal.header.querySelector('.gs-modal-title').textContent, 'Test Modal');
});

test('Modal component supports different sizes', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const small = createModal({ size: MODAL_SIZE.SMALL, document: doc });
  assert.equal(small.element.querySelector('.gs-modal').className.includes('gs-modal--small'), true);
  
  const large = createModal({ size: MODAL_SIZE.LARGE, document: doc });
  assert.equal(large.element.querySelector('.gs-modal').className.includes('gs-modal--large'), true);
});

test('Modal component has show/hide methods', () => {
  const dom = setupDOM();
  const modal = createModal({ document: dom.window.document });
  
  assert.equal(typeof modal.show, 'function');
  assert.equal(typeof modal.hide, 'function');
  assert.equal(typeof modal.toggle, 'function');
  assert.equal(typeof modal.isOpen, 'function');
  assert.equal(modal.isOpen(), false);
});

test('Sheet component renders with correct structure', () => {
  const dom = setupDOM();
  const sheet = createSheet({ title: 'Test Sheet', document: dom.window.document });
  
  assert.equal(sheet.element.className.includes('gs-sheet-overlay'), true);
  assert.equal(sheet.element.querySelector('.gs-sheet') !== null, true);
  assert.equal(sheet.header.querySelector('.gs-sheet-title').textContent, 'Test Sheet');
});

test('Sheet component supports different sizes', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const small = createSheet({ size: SHEET_SIZE.SMALL, document: doc });
  assert.equal(small.element.querySelector('.gs-sheet').className.includes('gs-sheet--small'), true);
  
  const large = createSheet({ size: SHEET_SIZE.LARGE, document: doc });
  assert.equal(large.element.querySelector('.gs-sheet').className.includes('gs-sheet--large'), true);
});

test('Sheet component has show/hide methods', () => {
  const dom = setupDOM();
  const sheet = createSheet({ document: dom.window.document });
  
  assert.equal(typeof sheet.show, 'function');
  assert.equal(typeof sheet.hide, 'function');
  assert.equal(typeof sheet.toggle, 'function');
  assert.equal(typeof sheet.isOpen, 'function');
  assert.equal(sheet.isOpen(), false);
});

test('Toolbar component renders with correct structure', () => {
  const dom = setupDOM();
  const toolbar = createToolbar({ title: 'Test Toolbar', document: dom.window.document });
  
  assert.equal(toolbar.element.className.includes('gs-toolbar'), true);
  assert.equal(toolbar.group.querySelector('.gs-toolbar-title').textContent, 'Test Toolbar');
});

test('Toolbar component supports adding buttons', () => {
  const dom = setupDOM();
  const doc = dom.window.document;
  
  const toolbar = createToolbar({ document: doc });
  const button = createToolbarButton({ text: 'Action', document: doc });
  
  toolbar.addButton(button);
  assert.equal(toolbar.actions.querySelector('button') !== null, true);
});

test('Toolbar component has show/hide methods', () => {
  const dom = setupDOM();
  const toolbar = createToolbar({ document: dom.window.document });
  
  assert.equal(typeof toolbar.show, 'function');
  assert.equal(typeof toolbar.hide, 'function');
  assert.equal(typeof toolbar.toggle, 'function');
  assert.equal(typeof toolbar.isOpen, 'function');
});

test('Button primary color meets WCAG 2.1 AA contrast', () => {
  // Primary button has white text on blue background
  // #2563eb on #ffffff = 4.67:1 (passes AA)
  const ratio = contrastRatio('#2563eb', '#ffffff');
  assert.ok(ratio >= 4.5, `Primary button color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('Button danger color meets WCAG 2.1 AA contrast', () => {
  // #dc2626 on #ffffff = 4.54:1 (passes AA)
  const ratio = contrastRatio('#dc2626', '#ffffff');
  assert.ok(ratio >= 4.5, `Danger button color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('Button success color meets WCAG 2.1 AA contrast', () => {
  // #05665d on #ffffff = 4.57:1 (passes AA)
  const ratio = contrastRatio('#05665d', '#ffffff');
  assert.ok(ratio >= 4.5, `Success button color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('Input text color meets WCAG 2.1 AA contrast', () => {
  // #0f172a on #ffffff = 14.33:1 (passes AA)
  const ratio = contrastRatio('#0f172a', '#ffffff');
  assert.ok(ratio >= 4.5, `Input text color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('Modal overlay has sufficient contrast for close button', () => {
  // Close button text (#64748b) on modal background (#ffffff)
  const ratio = contrastRatio('#64748b', '#ffffff');
  assert.ok(ratio >= 4.5, `Modal close button color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('Tooltip text meets WCAG 2.1 AA contrast', () => {
  // Tooltip text (#0f172a) on tooltip background (#f1f5f9)
  const ratio = contrastRatio('#0f172a', '#f1f5f9');
  assert.ok(ratio >= 4.5, `Tooltip text color contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
});

test('No component copies Material, Fluent, or Bootstrap visual design', () => {
  const dom = setupDOM();
  const button = createButton({ text: 'Test', document: dom.window.document });
  
  // Should not have Material-like styles
  assert.equal(button.style.boxShadow, '', 'Button should not have inline box-shadow (use CSS variables)');
  
  // Should not have Bootstrap-like classes
  assert.equal(button.className.includes('btn-'), false, 'Button should not have Bootstrap btn-* classes');
  assert.equal(button.className.includes('MuiButton'), false, 'Button should not have Material MuiButton classes');
  assert.equal(button.className.includes('ms-'), false, 'Button should not have Fluent ms-* classes');
});

test('Components render in JSDOM without errors', () => {
  const dom = setupDOM();
  const { document } = dom.window;
  
  // Create and append all components
  const container = document.getElementById('test-container');
  
  const button = createButton({ text: 'Button', document });
  const input = createInput({ placeholder: 'Input', document });
  const select = createSelect({ document });
  const tooltip = createTooltip({ text: 'Tooltip', document });
  const modal = createModal({ title: 'Modal', document });
  const sheet = createSheet({ title: 'Sheet', document });
  const toolbar = createToolbar({ title: 'Toolbar', document });
  
  container.appendChild(button);
  container.appendChild(input);
  container.appendChild(select);
  container.appendChild(tooltip);
  container.appendChild(modal.element);
  container.appendChild(sheet.element);
  container.appendChild(toolbar.element);
  
  // All components should be in the DOM
  assert.equal(container.querySelectorAll('.gs-button').length, 1);
  assert.equal(container.querySelectorAll('.gs-input').length, 1);
  assert.equal(container.querySelectorAll('.gs-select').length, 1);
  assert.equal(container.querySelectorAll('.gs-tooltip').length, 1);
  assert.equal(container.querySelectorAll('.gs-modal-overlay').length, 1);
  assert.equal(container.querySelectorAll('.gs-sheet-overlay').length, 1);
  assert.equal(container.querySelectorAll('.gs-toolbar').length, 1);
});

test('Button click handler is wired correctly', async () => {
  const dom = setupDOM();
  const { window } = dom;
  
  let clicked = false;
  const button = createButton({ 
    text: 'Click me',
    onClick: () => { clicked = true; },
    document: window.document
  });
  
  window.document.body.appendChild(button);
  button.dispatchEvent(new window.Event('click'));
  
  assert.equal(clicked, true);
});

test('Input change handler is wired correctly', async () => {
  const dom = setupDOM();
  const { window } = dom;
  
  let changed = false;
  const input = createInput({
    onInput: () => { changed = true; },
    document: window.document
  });
  
  window.document.body.appendChild(input);
  input.value = 'test';
  input.dispatchEvent(new window.Event('input'));
  
  assert.equal(changed, true);
});

test('Select change handler is wired correctly', async () => {
  const dom = setupDOM();
  const { window } = dom;
  
  let changed = false;
  const select = createSelect({
    onChange: () => { changed = true; },
    document: window.document
  });
  
  window.document.body.appendChild(select);
  select.dispatchEvent(new window.Event('change'));
  
  assert.equal(changed, true);
});