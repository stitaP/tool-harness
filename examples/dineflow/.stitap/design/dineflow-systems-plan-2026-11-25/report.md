# DineFlow Systems Build Plan: design → board

Board: **DineFlow** (draft): 35 stories in 4 main features (MF021, MF022, MF023, MF024)
Source: <projects>/dineflow/design/systems-plan.html

## Summary
Build the DineFlow restaurant operations platform: a billing and tables POS for dine-in, takeaway, delivery, and online orders; kitchen cook allocation and timing; GST invoicing and payments; customer-facing ordering and feedback; delivery tracking; and operational reports/dashboard for the demo restaurant in Visakhapatnam. The build is for the DineFlow owner/stakeholder team and demo restaurant users, using placeholder legal and owner data until supplied.

Stack: JavaScript/TypeScript, Node.js, React, React Native or Flutter for POS/customer/rider apps, PostgreSQL, Prisma or similar ORM, REST/GraphQL API, WebSocket or Server-Sent Events for live updates, Traccar Client for rider tracking, Expo/Capacitor for installable web apps, Payment gateway SDKs with test mode
Checking: Use automated tests with a test runner such as Jest/Vitest for unit and integration tests; end-to-end harness tests for payment flows, order lifecycle, kitchen allocation, delivery tracking, invoicing, and day close; simulate payments in test mode; use test cards and UPI test flows; keep GSTIN/FSSAI as placeholders; run commands such as npm test, npm run test:e2e, and simulator-based payment tests. No real payment keys in repository; keys only via environment variables.

## Research
11 of 11 questions answered (research.md), 0 PDF(s) read and saved in sources/.

## Prior art
- Raktim94/nodedr-restaurant-pos (AGPL-3.0, 311★): **reference** — Use it as a technical and product reference for the restaurant domain workflows, KDS queueing, billing, and reporting logic, then build the DineFlow stack-specific backend, apps, and integrations rather than forking it directly.
- satisfecho/pos (AGPL-3.0, 71★): **reference** — Use satisfecho/pos as a reference for order lifecycle, kitchen display, customer menu, tables, reports, and billing concepts, then port only the relevant domain logic into a new Node.js/TypeScript backend rather than forking the Python/Angular codebase.
- avocadopelvis/restaurant-web-app (MIT, 60★): **reference** — Use it only as a reference for customer ordering, cart, table booking, delivery tracking, and OTP UX patterns, then rebuild the core in the required Node/TypeScript/React/Postgres stack rather than forking it.

## Story check
24 story(ies) rewritten by the check, 8 added for uncovered requirements, 13 still flagged for review.

## Requirements still uncovered (check before approving)
- No story explicitly covers stock usage and wastage reporting together, only stock usage is implied in E4-S8.
- No story explicitly covers the requirement that every card has a test run by the harness and completion requires that card's test plus all earlier cards' tests, beyond E1-S6.
- No story explicitly covers owner-optional inputs such as UPI ID/merchant account or aggregator partner API access, though E2-S5 and E4-G3 may partially address payments/routing.
- No story explicitly covers the one-outlet, 24-table indoor/rooftop, takeaway counter, and 6 km delivery zone configuration in a single card.
- No story explicitly covers the full staff list including store keeper, cashiers, and waiters/captains beyond kitchen and delivery roles.
- No story explicitly covers GST at 5% restaurant service with INR prices and HSN/SAC handling in the menu catalog, though E2-G2 and E2-S4 partially cover it.

## Stories
- US0211 Scaffold DineFlow foundation from example reuse
- US0212 Add authentication and role foundation (after US0211)
- US0213 Add test-mode payment foundation (after US0212) ⚑
- US0214 Add order lifecycle and live updates (after US0213) ⚑
- US0215 Add refunds, tracking, and dashboard foundations (after US0214) ⚑
- US0216 Add chatbot, vendor quotes, guardrails, and harness (after US0215) ⚑
- US0217 Load real restaurant details and placeholders (after US0211)
- US0221 POS billing screen for order types and table state (after US0214)
- US0222 KOT and split bill operations (after US0221, US0214)
- US0223 Discounts and complimentary items with manager approval (after US0222, US0212)
- US0224 GST invoice generation with HSN/SAC and CGST/SGST split (after US0223, US0212)
- US0225 POS payment collection with UPI QR, cash, card, and mixed payments (after US0224, US0213)
- US0226 Day close with cash count and UPI reconciliation (after US0225, US0215)
- US0227 Delivery and rider billing surface integration (after US0225, US0226, US0216)
- US0228 Configure outlet setup and order zones (after US0221)
- US0229 Build menu catalog and pricing (after US0221, US0224)
- US0231 Add kitchen station and cook skill model (after US0221)
- US0232 Add KOT arrival dish assignment queue (after US0231, US0222) ⚑
- US0233 Add cook start and done timing (after US0232)
- US0234 Add head chef drag reassignment (after US0233)
- US0235 Add cook break and shift queue handover (after US0232, US0234) ⚑
- US0236 Add live wait time range and queue simulation (after US0232, US0233, US0235) ⚑
- US0237 Define staffing roster and skill shifts (after US0231)
- US0238 Learn median and spread prep times (after US0233) ⚑
- US0241 Customer wait-time estimate display (after US0236)
- US0242 Wait-time late alert and accuracy report (after US0241)
- US0243 Wait-time accuracy dashboard report (after US0242)
- US0244 Online and delivery ordering flow (after US0214, US0236)
- US0245 Delivery tracking and rider integration (after US0244, US0215)
- US0246 Customer feedback collection (after US0244) ⚑
- US0247 Sales and GST operational report (after US0224, US0226)
- US0248 Cook performance and stock usage reports (after US0233, US0224, US0215) ⚑
- US0249 Add sales breakdown by order dimensions (after US0247) ⚑
- US02410 Integrate delivery route planner (after US0245) ⚑
- US02411 Add table turn time report (after US0248) ⚑