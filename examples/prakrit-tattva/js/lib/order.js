// Order management system
export const ORDER_KEY = 'pt_last_order';
export const COUPON_KEY = 'pt_coupon';

export function buildOrder(items, customer, couponCode, date, rand) {
  // Calculate totals
  const totals = calculateTotals(items, undefined, couponCode);
  
  // Build order object
  return {
    id: generateOrderId(date, rand),
    date: date.toISOString(),
    customer: { ...customer },
    payment: customer.payment,
    lines: items.map(item => ({
      name: item.product.name,
      label: item.variant.label,
      qty: item.qty,
      lineTotal: item.variant.price * item.qty
    })),
    totals: {
      subtotal: totals.subtotal,
      discount: totals.discount,
      shipping: totals.shipping,
      total: totals.total
    }
  };
}

// Helper functions
function generateOrderId(date, rand) {
  const timestamp = date.toISOString().split('T')[0].replace(/-/g, '');
  return `PT-${timestamp}-${Math.floor(rand * 10000)}`;
}

// Mock calculateTotals function (would be implemented in cart.js)
function calculateTotals(items, shipping, couponCode) {
  // This would be the actual implementation
  return {
    subtotal: 0,
    discount: 0,
    shipping: 0,
    total: 0
  };
}