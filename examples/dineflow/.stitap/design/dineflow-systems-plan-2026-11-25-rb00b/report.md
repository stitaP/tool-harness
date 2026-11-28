# DineFlow Systems Plan: design → board

Board: **DineFlow (5)** (draft): 54 stories in 5 main features (MF040, MF041, MF042, MF043, MF044)
Source: <projects>/dineflow/design/systems-plan.html

## Summary
Building the installable DineFlow restaurant operating system for a single multi-cuisine family restaurant in Visakhapatnam, covering owner dashboard, cashier POS, waiter, kitchen, customer, rider, and stock apps around one shared domain, with billing, tables, kitchen allotment, live wait time, menu/recipes/stock, and online delivery flows. The build is for the restaurant owner and their operational team, with customer-facing ordering and rider tracking included where the plan requires them.

Stack: Plain Node.js ES modules on Node built-in http server, Shared TypeScript logic, JSON/JSONL data files, Installable web app with service worker and Server-Sent Events, Node built-in test runner, Traccar/VROOM/OSRM for rider GPS and routes
Checking: Use Node built-in test runner for project tests; run with Node built-in test runner commands; use Traccar/VROOM/OSRM for rider GPS/route simulation; use payment test mode for every payment and no real keys in repository, with keys only through environment variables; run every card test and require earlier cards' tests to pass; reuse tests/components from the first example project where required.

## Research
11 of 11 questions answered (research.md), 0 PDF(s) read and saved in sources/.

## Prior art
- Raktim94/nodedr-restaurant-pos (AGPL-3.0, 311★): **reference** — Use it as a technical and product reference for the restaurant domain workflows, KDS queueing, billing, and reporting logic, then build the DineFlow stack-specific backend, apps, and integrations rather than forking it directly.
- satisfecho/pos (AGPL-3.0, 71★): **reference** — Use satisfecho/pos as a reference for order lifecycle, kitchen display, customer menu, tables, reports, and billing concepts, then port only the relevant domain logic into a new Node.js/TypeScript backend rather than forking the Python/Angular codebase.
- avocadopelvis/restaurant-web-app (MIT, 60★): **reference** — Use it only as a reference for customer ordering, cart, table booking, delivery tracking, and OTP UX patterns, then rebuild the core in the required Node/TypeScript/React/Postgres stack rather than forking it.

## Story check
0 story(ies) rewritten by the check, 25 added for uncovered requirements, 30 still flagged for review.

## Requirements still uncovered (check before approving)
- One outlet, a multi-cuisine family restaurant in Visakhapatnam: 24 tables (indoor, rooftop), takeaway counter, own delivery within 6 km.
- Cashier: POS app (tablet / desktop) — Bills for dine-in, takeaway and delivery; split and merge bills; discounts with manager approval; UPI QR, card, cash; GST invoice; refunds request; shift close.
- Waiter (captain): Waiter app (phone) — Table map, take orders at the table, send KOTs, see each dish's live ready time, mark served, call for the bill.
- For every dish, the system must estimate when it will be ready, and for every order when all will be ready or delivered.
- Prep time per item per cook must be learned from recorded start/done times using median and spread of last 30 times, with standard time until data exists.
- Menu must support items, variants, add-ons, availability by time of day, photos, and recipes with ingredient quantities so every sale deducts stock.
- Prep time per item per cook, learned from recorded start / done times (median and spread of the last 30 times; the standard time until there is data).
- The customer app shows a range ("ready in 12-16 min"), never a single exact minute; the waiter app shows the same per dish; a delivery order adds the route time from the route planner and the rider's live position.
- Web dashboard, login, roles, installable app per role: `apps/console` (server, auth, accounts and roles, team apps under `/m/`)

## Stories
- US0401 Scaffold shared domain and JSON data core ⚑
- US0402 Build installable web app shell server (after US0401) ⚑
- US0403 Add Server-Sent Events live update channel (after US0402) ⚑
- US0404 Wire installable app shell to live events shell (after US0403) ⚑
- US0405 Add owner and role app foundation inputs (after US0404) ⚑
- US0406 Waiter served and bill-call workflow
- US0407 Owner placeholder configuration import screen (after US0405)
- US0411 Cashier dine-in order and table state capture (after US0405) ⚑
- US0412 Cashier takeaway and delivery order capture (after US0411) ⚑
- US0413 KOT generation and kitchen ticket flow (after US0412) ⚑
- US0414 Bill splits and merges (after US0413) ⚑
- US0415 Discounts and complimentary items with manager approval (after US0414) ⚑
- US0416 GST invoice generation and numbering (after US0415) ⚑
- US0417 POS payments with UPI QR, cash, card, and mixed in test mode (after US0416) ⚑
- US0418 Owner dashboard day close and sales summary (after US0417) ⚑
- US0419 Owner live sales dashboard screen (after US0405, US0411, US0418) ⚑
- US04110 Cashier shift close and refund approval flow (after US0417, US0418)
- US04111 Takeaway counter bill and payment capture (after US0412, US0416, US0417)
- US04112 Manager approval void and discount audit log (after US0415) ⚑
- US04113 Table order timing togetherness workflow (after US0411, US0413)
- US0421 Define kitchen stations and cook skills (after US0413)
- US0422 Add cook queue and shift load tracking (after US0421)
- US0423 Generate automatic dish allotment from KOT (after US0422, US0413)
- US0424 Add head chef reassignment and station pause (after US0423)
- US0425 Add cook start, done and prep timer workflow (after US0423, US0424)
- US0426 Add break and shift-end queue handover (after US0423, US0425)
- US0427 Add live kitchen wait-time estimate updates ⚑
- US0428 Multi-cuisine kitchen station configuration screen (after US0421, US0422)
- US0429 Add real staff skills and shift list (after US0421, US0422) ⚑
- US04210 Cook per-cook kitchen display queue (after US0422, US0423)
- US04211 Kitchen prep timer and bump reassignment alert (after US0424, US0425) ⚑
- US04212 Cook queue simulation and recalculation service (after US0422, US0423, US0425) ⚑
- US0431 Define menu items and station mapping (after US0421)
- US0432 Add menu variants and add-ons (after US0431) ⚑
- US0433 Add recipes and stock deduction (after US0432) ⚑
- US0434 Add live wait time estimator (after US0433, US0422, US0423, US0427) ⚑
- US0435 Add operational reporting inputs (after US0433, US0434) ⚑
- US0436 INR GST menu pricing screen (after US0431, US0432, US0433, US0416) ⚑
- US0437 Phone stock app with purchases and wastage (after US0433, US0435)
- US0438 Multi-cuisine recipe scaling and station handoff (after US0431, US0433, US0423) ⚑
- US0439 Live wait time report screen (after US0434, US0427) ⚑
- US04310 Operational stock purchase and supplier intake report (after US0433, US0437) ⚑
- US04311 Customer live wait time range display (after US0434, US04212)
- US04312 Menu time-based availability and photo menu (after US0431, US0432, US0433) ⚑
- US0441 Customer online ordering capture (after US0431, US0432, US0433) ⚑
- US0442 Customer feedback capture (after US0441)
- US0443 Delivery tracking and rider status flow (after US0441, US0412)
- US0444 Aggregator-facing delivery integration plan (after US0441, US0443)
- US0445 Delivery within six kilometer radius screen (after US0443, US0412)
- US0446 Build free order update notifier (after US0441, US0403, US0413)
- US0447 Rider app Traccar GPS connection status screen (after US0443, US0403)
- US0448 Customer table QR and online ordering app (after US0441, US0446, US0447, US0434) ⚑
- US0449 Late order alert and customer reason update (after US0434, US0446, US0448, US04212)
- US04410 Build restaurant ordering page and app (after US0441, US0446, US0448, US0417)