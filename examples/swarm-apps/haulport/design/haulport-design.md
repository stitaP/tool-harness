# HaulPort: on-demand goods transport

HaulPort books trucks, tempos and bikes to move goods within a city and between cities. Every persona has its own app,
and AI agents help each persona: a customer app, a driver app, a fleet-owner console, a dispatcher console, a support
desk and an admin console.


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
### 1. Customer app
- Book a vehicle: pickup and drop pins, stops, goods type and weight, vehicle type, helpers; instant fare estimate
  (distance by road through a routing adapter with a straight-line fallback, time, vehicle rates, surge rules); schedule
  for later; live tracking; OTP at pickup and drop; e-way bill fields as placeholders; invoices; ratings.
### 2. Driver app
- Go online, receive trip offers by distance and rating, accept/decline, navigation hand-off, trip steps, earnings,
  documents and vehicle checks, SOS.
### 3. Fleet owner, dispatcher, support, admin
- Fleet owner: vehicles, drivers, utilisation and earnings. Dispatcher: live map of vehicles (own canvas map with tiles
  through an adapter), manual assignment, re-assign on delay. Support: tickets with trip context. Admin: cities, vehicle
  types, rate cards, surge zones, payouts, reports.
### 4. AI agents for every persona (through an LLM adapter with a deterministic fallback for tests)
- Customer agent: books by chat ("move a fridge from A to B tomorrow 9 am"), answers fare and status questions.
- Driver agent: voice-style trip briefing, best next zone to wait in from demand history.
- Dispatcher agent: suggests assignments with reasons; flags late trips. Support agent: drafts replies from trip data.
- Admin agent: weekly insights on demand, cancellations and pricing.
### 5. Matching and pricing engine
- Assignment by nearest available suitable vehicle with fairness, batching for multiple stops, ETA, cancellation fees.
## Definition of done
- `node --test` passes; `node server.mjs --port 4705` serves every app; an end-to-end test books a trip by chat, matches
  a driver, runs pickup and drop with OTPs and live GPS, pays in test mode, and shows the trip on the fleet and admin
  reports.
