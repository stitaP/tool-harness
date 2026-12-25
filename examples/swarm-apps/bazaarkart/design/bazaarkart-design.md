# BazaarKart: an online marketplace suite

BazaarKart is a multi-seller online marketplace: a shopping app for customers, a seller centre, a warehouse and delivery
app, a support desk and an admin console, with search, cart, checkout, payments (test mode), orders, returns and reviews.


## Tech stack and constraints
- Node.js 22+ server, ES modules, no framework: `node:http`, `node:sqlite` for data, `node:test` for tests. No paid services
  and no API keys in the repository; any outside service sits behind an adapter with a fake for tests.
- Front end: plain HTML, CSS and JavaScript modules in `public/`, responsive for phone, tablet and desktop, installable PWA.
- Pure logic in `src/` with a test in `tests/` for every module (`node --test`).
- Original name, look and icons: do not copy any existing product's branding, layout, artwork or trademarks.
- Reuse first: earlier stitaP projects (the cookie company, DineFlow, GridSight and the harness's own tools) already have
  accounts, sessions, payments (UPI test mode), live updates (SSE), GPS tracking, a tutorial recorder and office file readers;
  copy and adapt them before writing new code.

## Features
### 1. Catalogue and search
- Categories, products with variants (size, colour), images, specifications, stock per warehouse; full-text search with
  typo tolerance (own index), filters (price, brand, rating, delivery time), sort, recommendations (also bought, similar).
### 2. Customer app
- Accounts with addresses, wishlist, cart, coupons, checkout with delivery slot, payment (UPI QR and card through a
  test-mode adapter, cash on delivery), order tracking with live updates, cancel, return and refund, ratings and reviews
  with photos, questions and answers.
### 3. Seller centre
- Seller onboarding with document upload (fake KYC adapter), listings with bulk CSV upload, pricing and offers, orders to
  pack, invoices with GST fields as placeholders, payouts statement, performance dashboard.
### 4. Fulfilment and delivery
- Warehouses, pick lists, packing, shipping labels, courier hand-off; a delivery app with route, OTP at the door, proof
  photo, live GPS (reuse DineFlow rider tracking).
### 5. Support and admin
- Support tickets with chat; admin console for sellers, categories, commissions, banners, fraud flags (rules), reports.
## Definition of done
- `node --test` passes; `node server.mjs --port 4704` serves every app; an end-to-end test runs: seller lists a product,
  customer searches, adds to cart, applies a coupon, pays in test mode, the warehouse packs, the rider delivers with OTP,
  the customer returns it and the refund is recorded.
