# Prior art for DineFlow Systems Build Plan

Free-licensed repositories that already do part of this. They were downloaded read-only (shallow clone); nothing in them was run.

## Raktim94/nodedr-restaurant-pos — REFERENCE
https://github.com/Raktim94/nodedr-restaurant-pos · AGPL-3.0 · 311★ · last push 2026-11-24 · TypeScript · local copy: .stitap/design/dineflow-systems-plan-2026-11-25/prior-art/Raktim94__nodedr-restaurant-pos

The repo is a strong domain fit for a restaurant POS with tables, KDS, delivery, GST/UPI billing, inventory, and reports, but its NestJS/Next.js/offline-first stack and broad feature scope differ substantially from the requested Node/React/Prisma build. It is not stale at the last push, but the breadth suggests it may be more platform than the focused demo restaurant needs.

How to use it: Use it as a technical and product reference for the restaurant domain workflows, KDS queueing, billing, and reporting logic, then build the DineFlow stack-specific backend, apps, and integrations rather than forking it directly.

Already does:
- dine-in, takeaway, delivery, and online order types
- table states such as free, seated, ordered, food served, bill asked, paid
- kitchen display and station-based cooking
- GST invoicing and UPI payments
- customer ordering and feedback
- delivery workflow
- sales reports and dashboard

Missing:
- the exact 24-table state machine, six waiter roles, eight station skills, shifts, and 80-item menu may need adaptation
- Traccar Client rider tracking integration is not the stated stack choice
- queue simulation with per-dish start/ready times and estimate accuracy may be present but needs verification
- React Native/Flutter rider and waiter apps are not clearly aligned with Expo/Capacitor approach

Risks:
- AGPL-3.0 license requires compliance review and possibly open-sourcing derived work
- NestJS and Next.js backend/frontend stack mismatch with the proposed stack
- offline-first architecture may add unnecessary complexity for the demo
- large migration history and many features could increase onboarding risk
- AGPL-3.0 is copyleft: code copied from it brings its license terms with it (derived work must stay under AGPL-3.0).

## satisfecho/pos — REFERENCE
https://github.com/satisfecho/pos · AGPL-3.0 · 71★ · last push 2026-11-24 · Python · local copy: .stitap/design/dineflow-systems-plan-2026-11-25/prior-art/satisfecho__pos

The repo is a strong restaurant POS/ordering concept and covers much of the operational domain, but it is not a good direct starting point because it uses Python/FastAPI/Angular instead of the required Node.js/TypeScript/React stack and is multi-tenant SaaS-oriented rather than a single demo restaurant. It also appears broad and potentially half-finished relative to the detailed queue, rider tracking, GST, and estimate-accuracy requirements.

How to use it: Use satisfecho/pos as a reference for order lifecycle, kitchen display, customer menu, tables, reports, and billing concepts, then port only the relevant domain logic into a new Node.js/TypeScript backend rather than forking the Python/Angular codebase.

Already does:
- order lifecycle with item-level status and partial delivery
- kitchen display with real-time updates
- customer menu and ordering
- table management and QR codes
- sales reports and exports
- payments via Stripe/Revolut plus cash/card terminal
- billing customers and invoices
- tax-inclusive pricing

Missing:
- delivery rider live tracking via Traccar Client
- cook performance and prep-time learning from last 30 start/done times
- queue simulation with recalculation on every change
- customer/waiter delivery-ready time ranges and late alerts
- dashboard estimate accuracy against shown ranges
- GST invoicing summary and Indian GSTIN/FSSAI handling
- React Native/Flutter POS customer rider apps
- Node.js/TypeScript/Prisma backend
- cash handling and restaurant-specific POS workflows
- single-outlet demo restaurant requirements

Risks:
- maintenance risk from Python/Angular stack mismatch and unfamiliar FastAPI/SQLModel patterns
- quality risk from broad multi-tenant SaaS scope and many agent-generated or experimental files
- stack risk because the required Node/TypeScript ecosystem is absent
- license risk because AGPL-3.0 may require open-source compliance for a fork or network use if incorporated
- AGPL-3.0 is copyleft: code copied from it brings its license terms with it (derived work must stay under AGPL-3.0).

## avocadopelvis/restaurant-web-app — REFERENCE
https://github.com/avocadopelvis/restaurant-web-app · MIT · 60★ · last push 2023-11-22 · HTML · local copy: .stitap/design/dineflow-systems-plan-2026-11-25/prior-art/avocadopelvis__restaurant-web-app

The repo is a Flask/HTML/CSS/JavaScript restaurant web app called Silver Leaf with table booking, online ordering, delivery tracking, and OTP flows, but it does not match the proposed Node/TypeScript/React/Postgres stack and is stale and incomplete for the DineFlow scope.

How to use it: Use it only as a reference for customer ordering, cart, table booking, delivery tracking, and OTP UX patterns, then rebuild the core in the required Node/TypeScript/React/Postgres stack rather than forking it.

Already does:
- customer online ordering and cart flow
- table booking/reservation page
- delivery tracking page
- phone OTP/login flow
- basic menu/cart/order templates

Missing:
- no dine-in/takeaway/delivery/POS kitchen workflow
- no table states such as free, seated, ordered, food served, bill asked, paid
- no kitchen stations, cook allocation, queue simulation, or cook performance
- no GST invoicing, payments, or payment test mode
- no waiter captain workflow or POS
- no operational reports, sales analytics, stock usage, or wastage
- no multi-cuisine 80-item menu with variants/add-ons/recipes
- no rider Traccar integration or live route timing
- no React Native/Flutter customer/rider apps
- no PostgreSQL/Prisma architecture

Risks:
- major stack mismatch from Flask to Node/TypeScript/React/Postgres
- stale repository with last push in 2023 and incomplete implementation
- SQLite/Authy/Twilio/Google Maps dependencies may not fit DineFlow requirements
- license MIT is acceptable but project maturity is low
- HTML/static templates and Python backend would require substantial rewrite rather than reuse
