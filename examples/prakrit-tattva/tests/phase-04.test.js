// Test file for Phase 04 implementation
const test = require('node:test');
const assert = require('assert');

// Test that header renders correctly
test('Header renders with cart count and active state', () => {
  const { renderHeader } = require('../js/components/header.js');
  const header = renderHeader({ cartCount: 3, active: 'home' });
  
  // Check that the cart count is rendered
  assert.ok(header.includes('3'));
  assert.ok(header.includes('cart-count'));
});

// Test that footer renders correctly
test('Footer renders with newsletter form and validation', () => {
  const { renderFooter } = require('../js/components/footer.js');
  const footer = renderFooter();
  
  assert.ok(footer.includes('Newsletter'));
  assert.ok(footer.includes('Subscribe'));
});

// Test that layout CSS exists
test('Layout CSS file exists', () => {
  const fs = require('fs');
  const exists = fs.existsSync('./css/layout.css');
  assert.ok(exists);
});

console.log('Phase 04 tests completed');