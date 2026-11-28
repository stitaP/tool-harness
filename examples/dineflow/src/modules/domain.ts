// US0401: Shared domain types for the core restaurant entities.
// Source of truth: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md (spec line 59 area).

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  currency: string;
  recipe?: Recipe;
  available: boolean;
}

export interface Recipe {
  ingredients: Array<{ itemId: string; quantity: number }>;
}

export interface MenuItemVariant {
  id: string;
  itemId: string;
  name: string;
  priceDelta: number;
}

export interface Addon {
  id: string;
  itemId: string;
  name: string;
  price: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  loyaltyPoints: number;
}

export interface OrderItem {
  itemId: string;
  variantId?: string;
  addonIds?: string[];
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  customerId?: string;
  items: OrderItem[];
  status: 'pending' | 'confirmed' | 'preparing' | 'ready' | 'served' | 'cancelled';
  createdAt: string;
  total: number;
}

export interface Table {
  id: string;
  seats: number;
  currentOrderId?: string;
}

export interface Payment {
  id: string;
  orderId: string;
  amount: number;
  method: 'cash' | 'upi' | 'card' | 'wallet';
  status: 'pending' | 'paid' | 'refunded';
  paidAt?: string;
}
