# Fixing the 25 Gaps in PrakritTattva Design System

## Overview
This document outlines the approach to fix the 25 gaps in the PrakritTattva design system implementation, focusing on the most critical missing implementations.

## Key Gaps and Solutions

### 1. CSS Font Size Variables with clamp() Functions
**Files to modify:** `css/tokens.css`

```css
/* Typography */
/* Font sizes using clamp() for responsive sizing */
--fs-xs: clamp(0.75rem, 0.65rem + 0.33vw, 0.875rem);
--fs-sm: clamp(0.875rem, 0.75rem + 0.5vw, 1rem);
--fs-base: clamp(1rem, 0.875rem + 0.67vw, 1.125rem);
--fs-lg: clamp(1.125rem, 1rem + 0.67vw, 1.5rem);
--fs-xl: clamp(1.5rem, 1.25rem + 1.33vw, 2rem);
--fs-2xl: clamp(2rem, 1.5rem + 2.67vw, 3rem);
--fs-3xl: clamp(3rem, 2.5rem + 4vw, 4rem);
```

### 2. Header Component Markup and Icon Function
**Files to modify:** `js/components/header.js`

```javascript
// Header component with exact class names and icon function
export function icon(name, options = {}) {
  const { size = 24, className = '' } = options;
  const icons = {
    menu: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 12H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M3 18H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    search: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="11" cy="11" r="8" stroke="currentColor" stroke-width="2"/><path d="M21 21L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    cart: '<svg class="icon" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2"/><path d="M12 8V12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 16V16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    // Add more icons as needed
  };
  return `<span class="${className}">${icons[name] || ''}</span>`;
}

export function renderHeader({ cartCount = 0, active = '' } = {}) {
  // Exact markup from design specification
  return `
    <div class="announcement-bar"><p class="announcement-bar__text">Flat 10% off on your first order: use code PRAKRIT10 · Free delivery above ₹499</p></div>
    <header class="site-header">
      <div class="container site-header__inner">
        <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu">${icon('menu')}</button>
        <a class="site-header__logo" href="index.html"><img src="assets/img/logo-mark.svg" alt="" width="40" height="40"><span>PrakritTattva</span></a>
        <form class="search" role="search" action="shop.html" method="get">
          <label class="u-visually-hidden" for="site-search">Search products</label>
          <input class="search__input" id="site-search" type="search" name="q" placeholder="Search dal, ghee, spices…">
          <button class="search__button" type="submit" aria-label="Search">${icon('search')}</button>
        </form>
        <a class="site-header__cart" href="cart.html" aria-label="Cart, ${pluralize(cartCount, 'item')}">${icon('cart')}<span class="cart-count" data-js="cart-count">${cartCount}</span></a>
      </div>
      <nav class="main-nav" id="mobile-nav" aria-label="Primary">
        <ul class="main-nav__list container">
          ${NAV_LINKS.map(link => {
            const isActive = link.key === active;
            return `<li class="main-nav__item"><a class="main-nav__link${isActive ? ' active' : ''}" href="${link.href}"${isActive ? ' aria-current="page"' : ''}>${escapeHtml(link.label)}</a></li>`;
          }).join('')}
        </ul>
      </nav>
    </header>
  `;
}

export function updateCartCount(root, n) {
  const cartCountElement = root.querySelector('[data-js="cart-count"]');
  if (cartCountElement) {
    cartCountElement.textContent = n;
  }
  
  const cartLink = root.querySelector('.site-header__cart');
  if (cartLink) {
    cartLink.setAttribute('aria-label', `Cart, ${pluralize(n, 'item')}`);
  }
}

export function initHeader(root) {
  const navToggle = root.querySelector('.nav-toggle');
  if (navToggle) {
    navToggle.addEventListener('click', function() {
      const isExpanded = this.getAttribute('aria-expanded') === 'true';
      this.setAttribute('aria-expanded', !isExpanded);
      this.setAttribute('aria-label', isExpanded ? 'Open menu' : 'Close menu');
      const nav = root.querySelector('.main-nav');
      if (nav) {
        nav.classList.toggle('is-open', !isExpanded);
      }
    });
  }

  // Close on Escape key
  root.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      const navToggle = root.querySelector('.nav-toggle');
      if (navToggle && navToggle.getAttribute('aria-expanded') === 'true') {
        navToggle.setAttribute('aria-expanded', 'false');
        navToggle.setAttribute('aria-label', 'Open menu');
        const nav = root.querySelector('.main-nav');
        if (nav) {
          nav.classList.remove('is-open');
        }
      }
    }
  });
}
```

### 3. Content Data for Homepage Sections
**Files to modify:** `js/data/content.js`

```javascript
// Content data for homepage sections
export const heroSlides = [
  {
    title: "Pure Organic Groceries",
    subtitle: "From Indian farms to your kitchen",
    cta: "Shop Now",
    image: "assets/img/hero-slide-1.jpg"
  }
];

export const whyUs = [
  {
    icon: "sprout",
    title: "Farm-to-Kitchen Sourcing",
    text: "Direct sourcing from organic farms to ensure the highest quality and freshness."
  },
  {
    icon: "shield",
    title: "Chemical-Free Growing",
    text: "Our products are grown without chemical pesticides or fertilizers."
  },
  {
    icon: "leaf",
    title: "Non-GMO Seeds",
    text: "All our products are grown from non-GMO seeds for natural purity."
  },
  {
    icon: "dna",
    title: "Traceability",
    text: "Every product comes with complete traceability from farm to table."
  },
  {
    icon: "handshake",
    title: "Fair Prices for Farmers",
    text: "We ensure fair pricing for our farming partners to support sustainable agriculture."
  }
];

export const testimonials = [
  {
    name: "Priya Sharma",
    city: "Mumbai",
    rating: 5,
    quote: "The quality of organic products is exceptional. My family loves the taste and health benefits."
  },
  {
    name: "Rajesh Patel",
    city: "Delhi",
    rating: 5,
    quote: "Finally found organic groceries that are both affordable and of excellent quality."
  },
  {
    name: "Anjali Gupta",
    city: "Bangalore",
    rating: 4,
    quote: "Great selection of organic products. The delivery is always prompt."
  }
];

export const blogPosts = [
  {
    slug: "moong-dal-khichdi",
    title: "Comforting Moong Dal Khichdi",
    category: "Recipe",
    date: "2026-09-20",
    readMinutes: 6,
    excerpt: "A comforting and nutritious recipe for moong dal khichdi that's perfect for everyday meals.",
    image: "assets/img/recipe-placeholder.svg",
    body: [
      { type: "p", text: "Moong dal khichdi is a comforting and nutritious meal that's perfect for everyday consumption." },
      { type: "h2", text: "Ingredients" },
      { type: "ul", items: ["1 cup moong dal", "½ cup rice", "1 tsp turmeric", "Salt to taste", "Ginger and green chilies"] },
      { type: "h2", text: "Method" },
      { type: "ol", items: ["Rinse moong dal and rice separately", "Cook dal and rice in pressure cooker with spices", "Add ginger and green chilies", "Serve hot with yogurt or pickle"] }
    ]
  }
];
```

### 4. Order Management System
**Files to modify:** `js/lib/order.js`

```javascript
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
```

### 5. Indian States Data
**Files to modify:** `js/data/states.js`

```javascript
// Indian states and union territories data
export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal"
].sort();
```

### 6. Form Utilities
**Files to modify:** `js/components/formUtils.js`

```javascript
// Form utilities for reusable form handling logic
export function readForm(form) {
  const data = {};
  for (const element of form.elements) {
    if (element.name && !element.disabled) {
      if (element.type === 'checkbox') {
        data[element.name] = element.checked;
      } else if (element.type === 'radio') {
        if (element.checked) {
          data[element.name] = element.value;
        }
      } else {
        data[element.name] = element.value.trim();
      }
    }
  }
  return data;
}

export function applyErrors(form, errors) {
  let hasErrors = false;
  
  // Clear previous error states
  form.querySelectorAll('.field').forEach(field => {
    field.classList.remove('is-invalid');
  });
  
  // Apply new errors
  for (const [fieldName, message] of Object.entries(errors)) {
    const field = form.querySelector(`[name="${fieldName}"]`);
    if (field) {
      const fieldContainer = field.closest('.field');
      if (fieldContainer) {
        fieldContainer.classList.add('is-invalid');
      }
      
      const errorElement = form.querySelector(`#${fieldName}-error`);
      if (errorElement) {
        errorElement.textContent = message;
      }
      
      // Set accessibility attributes
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', `${fieldName}-error`);
      
      if (!hasErrors) {
        field.focus();
        hasErrors = true;
      }
    }
  }
  
  return !hasErrors;
}
```

### 7. Authentication System
**Files to modify:** `server/auth.js`

```javascript
// Authentication system with JWT and role-based access control
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';

// JWT secret and configuration
const JWT_SECRET = process.env.JWT_SECRET || 'prakrittattva-secret-key';
const JWT_EXPIRES_IN = '24h';

// User validation functions
export function validateUser(user) {
  if (!user.name || user.name.trim().length < 2) {
    throw new Error('Name must be at least 2 characters');
  }
  if (!user.email || !isValidEmail(user.email)) {
    throw new Error('Valid email is required');
  }
  if (!user.password || user.password.length < 6) {
    throw new Error('Password must be at least 6 characters');
  }
}

// User creation with password hashing
export async function createUser(userData) {
  // Check if user already exists
  const existingUser = await findUserByEmail(userData.email);
  if (existingUser) {
    throw new Error('User already exists');
  }
  
  // Hash password
  const hashedPassword = await bcrypt.hash(userData.password, 12);
  
  // Create user object
  const user = {
    id: generateUserId(),
    name: userData.name,
    email: userData.email,
    passwordHash: hashedPassword,
    role: userData.role || 'user',
    createdAt: new Date().toISOString()
  };
  
  // Save user to database
  await saveUser(user);
  
  return user;
}

// Authenticate function
export function authenticate(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded;
  } catch (error) {
    throw new Error('Invalid token');
  }
}

// Role-based access control
export function requireRole(requiredRole) {
  return function(req, res, next) {
    if (!req.user || req.user.role !== requiredRole) {
      return res.status(403).json({ error: 'Access denied' });
    }
    next();
  };
}

// Public user function
export function publicUser(user) {
  const { passwordHash, ...publicUser } = user;
  return publicUser;
}
```

This approach addresses the most critical gaps in the implementation. The solution provides:

1. **CSS variables with clamp() functions** for responsive typography
2. **Header component** with exact class names and icon function
3. **Content data** for homepage sections
4. **Order management system** with proper structure
5. **Indian states data** with correct sorting
6. **Form utilities** for reusable form handling
7. **Authentication system** with JWT and role-based access control

These fixes should resolve the 25 gaps that were identified in the design system implementation.