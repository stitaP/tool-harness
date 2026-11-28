# DineFlow Systems Plan

# DineFlow Systems Plan

Plan for review · 25 Nov 2026 · built by the stitaP tool harness with the Flint 40B model

DineFlow is a restaurant point-of-sale and operations product: billing, tables, kitchen order tickets, menu and stock,
online orders, delivery and reports, in one system with a web dashboard and a separate app for every person who works
with it. It covers what common Indian restaurant POS products do and adds two things they lack:
work allotment to individual cooks and a live, honest wait time for every customer's food.

This is the second example project. The first (Oat & Ember Bakes, in `examples/oat-and-ember-bakes`)
already built UPI payments, payment-screenshot checks, order updates, GPS fleet tracking, route planning, refunds,
a role-based console with installable team apps, dashboards and a chatbot. DineFlow must reuse those instead of
rebuilding them: every card that needs one of them copies the example's file or pack (READY TOOLS) and adapts names.

## Demo restaurant (fictional data)

- One outlet, a multi-cuisine family restaurant in Visakhapatnam: 24 tables (indoor, rooftop), takeaway counter, own delivery within 6 km.

- Kitchen stations: tandoor, curry, Chinese wok, grill, dosa/tiffin, beverages and desserts.

- Kitchen staff: 1 head chef, 8 cooks with different station skills and shifts (lunch 11:00-16:00, dinner 18:00-23:30).

- Menu of about 80 items with variants (half/full), add-ons and recipes; prices in INR with GST at 5% (restaurant service).

- 3 delivery riders with phones (Traccar Client app), 1 store keeper, 2 cashiers, 6 waiters (captains).

- Every name, number, GSTIN and FSSAI number in the demo is a placeholder; real ones come only from the owner.

## Stakeholders and their apps

Who | App | What they do in it |

Owner / manager | Web dashboard (desktop) | Live sales, table status, kitchen load per cook, wait-time accuracy, stock alerts, staff, menu and prices, reports, day close, settings, accounts and roles. |

Cashier | POS app (tablet / desktop) | Bills for dine-in, takeaway and delivery; split and merge bills; discounts with manager approval; UPI QR, card, cash; GST invoice; refunds request; shift close. |

Waiter (captain) | Waiter app (phone) | Table map, take orders at the table, send KOTs, see each dish's live ready time, mark served, call for the bill. |

Head chef | Kitchen allotment board (tablet) | Every ticket split into dishes, each dish assigned to a cook; drag to reassign; see each cook's queue and load; pause a station; mark items out of stock. |

Cook | Cook app (kitchen display per cook, tablet or phone) | Only my queue, in order; start / done per dish; my prep timer; a bump when a dish is reassigned to me. |

Customer | Customer app (web app, table QR and online) | Scan the table QR, see the menu, order, see each dish's live wait time, call the waiter, pay by UPI; online orders for pickup or delivery with live tracking. |

Delivery rider | Rider app (phone) + Traccar Client | Assigned orders, pickup ready time, route, mark picked up / delivered, cash collected. |

Store keeper | Stock app (phone) | Receive purchases, daily stock count, wastage, low-stock list, purchase requests. |

All apps are installable web apps from one server with one login and roles, like the example's console and team apps.
Each of the eight apps above gets its own card (or cards) on the board: owner dashboard, cashier POS, waiter app, head-chef allotment board,
cook app, customer app, rider app and stock app.

## Stack and data (fixed: the same as the first example project)

- Plain Node.js ES modules (`.mjs`) on Node's built-in `http` server, like `apps/console/server.mjs`; shared logic in TypeScript under `src/modules/`, as in the example.

- Data in JSON / JSONL files under `data/` (folder set by an environment variable, like the example's `CC_DATA`), written atomically. No database server.

- Every app is an installable web app (manifest + service worker) served from `apps/console/public`; live updates by Server-Sent Events from the same server.

- Tests with Node's built-in runner (`node --test`); each card's check command is a `node --test` file under `tests/`.

- Rider GPS through the example's Traccar pack (docker compose), routes through its VROOM / OSRM pack.

- Do NOT use PostgreSQL, Prisma or any ORM, React, React Native, Flutter, Expo, Capacitor or GraphQL, and add no new npm packages unless a card says why the example has nothing that works. Research findings about other stacks are background only.

## What it covers

### 1. Billing and tables (POS)

Order types dine-in, takeaway, delivery, online. Table map with states (free, seated, ordered, food served, bill asked, paid).
KOT per order round. Split by items or equal shares, merge tables, move table. Discounts and complimentary items need a manager PIN.
GST invoice with HSN/SAC, CGST/SGST split; invoice numbers per financial year. Payments: UPI QR to the restaurant's own account with
status check and payment-screenshot UTR check, cash, card (recorded), mixed. Day close: cash count, UPI matched against the bank statement.

### 2. Kitchen: work allotment to individual cooks (new)

Each menu item belongs to a station and has a standard prep time and the skills it needs. Each cook has station skills
(with a level), a shift and a live queue. When a KOT arrives, every dish is assigned automatically to the cook who can finish it
earliest: skill for the station, current queue, dishes already cooking that can be batched (two butter naans together), and fairness
across the shift. The head chef sees the plan and can drag a dish to another cook; the app never moves a dish a cook has started.
Items of one table are timed to finish together (a starter is fired first, mains are held so that the table's mains are ready together).
When a cook goes on break or the shift ends, the queue is moved to the others. Every start and done is recorded.

### 3. Live wait time for every customer (new)

For every dish the system estimates when it will be ready, and for every order when all of it will be on the table or out for delivery:

- Prep time per item per cook, learned from recorded start / done times (median and spread of the last 30 times; the standard time until there is data).

- A queue simulation over every cook's queue gives each dish's start and ready time; it is recalculated on every change (new order, start, done, reassignment, a cook on break).

- The customer app shows a range ("ready in 12-16 min"), never a single exact minute; the waiter app shows the same per dish; a delivery order adds the route time from the route planner and the rider's live position.

- When an order will be late by more than 5 minutes against what was shown, the waiter and the head chef get an alert and the customer's screen updates with a reason.

- The dashboard reports estimate accuracy (shown range against the real ready time) per item, cook and hour, so the estimates can be judged.

### 4. Menu, recipes and stock

Items, variants, add-ons, availability by time of day, photos. Recipe per item (ingredient quantities), so every sale deducts stock.
Purchases from vendors, stock counts, wastage, low-stock alerts, expiry dates. Out-of-stock items disappear from every app at once.

### 5. Online orders and delivery

The restaurant's own ordering page and app (pickup or delivery), with UPI payment and order updates by Telegram / WhatsApp / email.
Food aggregator integrations (Swiggy, Zomato) need partner API access; the plan keeps a clear adapter and a manual entry screen until the owner has it.
Own delivery: riders tracked with Traccar, routes from VROOM on OSRM roads, a live tracking link for the customer, the ETA from kitchen ready time plus route time.

### 6. Customers, feedback and reports

Customer records with phone, visits and favourite dishes, simple loyalty points, feedback per order. Reports: sales by hour, item, category,
order type and payment method; GST summary; cook performance (dishes, average prep time against standard, rework); table turn time; wait-time accuracy; stock usage and wastage.

## Reuse from the first example project

DineFlow need | Reused from examples/oat-and-ember-bakes |

Web dashboard, login, roles, installable app per role | `apps/console` (server, auth, accounts and roles, team apps under `/m/`) |

Customer ordering, cart, order timeline | `apps/console` shop app (`/shop/`), `customer.mjs` |

UPI QR to own account, status checks, bank statement match | `src/modules/upi.ts`, `src/modules/statement.ts`, `src/modules/payments.ts` (test mode), Paytm QR status |

Payment-screenshot UTR check | `services/utr-ocr` |

Free order updates (Telegram, WhatsApp, email) | the console's order-update notifier |

Refunds wait for a person's approval | `services/orders/src/refund-intake.ts` |

Rider GPS tracking, geofences (restaurant, delivery zone) | `harness/packs/fleet-traccar`, `src/modules/tracking.ts`, `geofences.ts`, `maps.ts` |

Delivery routes and ETAs | `harness/packs/routing-vroom-osrm`, `src/modules/routes.ts`, `dayPlan.ts` (OSRM data for Andhra Pradesh already on this Mac) |

Dashboards (trends, pipeline) | `harness/dashboards/render.ts`, `trending.ts` |

Order-taking chatbot | `packages/chatbot`, `harness/tools/llm-chatbot/workflow.ts` |

Vendor quotes for raw materials | `erpnext/vendor/sealed_quotes.py` logic, `src/modules/auction.ts` |

Feature guardrails | `scripts/check_feature_rigor.py` |

New code is only what the restaurant needs that the example lacks: tables and KOTs, GST restaurant invoices, the kitchen allotment engine,
the wait-time estimator, the cook, waiter, head-chef, rider and stock apps, recipes with stock deduction, and the reports.

## How an order moves

flowchart LR
C[Customer app / Waiter app] -->|order| P[POS: order + KOT]
P -->|dishes| A[Allotment engine]
A -->|queue per cook| K[Cook apps]
K -->|start / done| A
A -->|ready times| W[Wait-time estimator]
W -->|live range| C
W -->|late alert| H[Head chef + waiter]
P -->|bill| B[Billing: GST invoice, UPI QR, OCR check]
P -->|delivery| R[Route planner VROOM + OSRM]
R --> D[Rider app + Traccar]
D -->|position| W
B --> S[Stock: recipe deduction]
B --> O[Owner dashboard + reports]

## Finish line

An end-to-end test, run by the harness in a browser: a customer scans a table QR and orders three dishes from two stations;
the dishes are allotted to two cooks; the customer sees a wait range; the cooks start and finish; the estimate updates;
the waiter marks served; the cashier bills with a UPI QR in test mode and the payment is confirmed; stock drops by the recipes;
the dashboard shows the sale, the cooks' times and the estimate's accuracy. A second test does the same for a delivery order with a
simulated rider position and route ETA.

## Rules for the build

- Test mode for every payment; no real keys in the repository (keys only through environment variables).

- No invented legal numbers: GSTIN and FSSAI stay placeholders until the owner gives them.

- Every card has a test that the harness runs; a card is done only when its test and the earlier cards' tests pass.

- Reuse first: a card that needs something listed under Reuse copies it from the example project.

## Owner inputs (later, not needed to start)

- Real restaurant name, address, GSTIN, FSSAI licence number.

- Real menu with prices, recipes and prep times; real staff list with skills and shifts.

- UPI ID / merchant account for payments; aggregator partner API access if wanted.