# Owner data: brand, legal, catalog and operations (given by the owner, 2026-11-18)

These are the owner's own facts. Use them exactly as written. Where the Systems Plan or the first request differs (it named
chocolate, vanilla, badam and milk cookies), this catalog replaces it.

## Placeholder rules (read first)
- The GSTIN below is marked by the owner as a fictional format, and the FSSAI licence number is not yet confirmed as issued.
  Treat both as PLACEHOLDERS: use them in test data and drafts only, show them as "pending" on any public page, label or invoice,
  and never publish or print them until the owner confirms the real numbers. FSSAI rules require the real licence number on labels.
- The brand name is decided: Oat & Ember Bakes. Keep it in one setting so it can be changed in one place.
- "Organic jaggery powder" may only be called organic on packs and the site once the supplier's organic certificate is on file.

## Brand identity and legal registrations
- Brand name: Oat & Ember Bakes (decided 2026-11-18). Legal entity: Oat & Ember Artisanal Foods Pvt. Ltd.
- Founders: Meera and Kabir. Founded: November 2026.
- GSTIN: 37AAAAA0000A1Z5 (Andhra Pradesh state code 37; owner says fictional PAN-based format — placeholder)
- FSSAI State/Central Licence No.: 10000000000000 (Category 07 — Bakery Products, valid Nov 2026 – Nov 2031; placeholder until confirmed)
- Registered kitchen and office: Plot 7, Example Industrial Estate, Sample Nagar, Visakhapatnam, Andhra Pradesh – 530000
- Customer support: hello@oatandember.in | +91 90000 12345

## Product catalog and master recipes (per 10 kg dough batch)

| SKU | Pack size and MRP (incl. 18% GST) | Shelf life | Core ingredients per 10 kg dough batch | Dietary and allergens |
| --- | --- | --- | --- | --- |
| 1. Ragi Chocolate Cookies | 200 g pouch — ₹220 | 60 days | Sprouted ragi (finger millet) flour 3.2 kg; whole wheat atta 1.2 kg; unsalted butter 2.2 kg; organic jaggery powder 1.8 kg; Dutch-processed cocoa powder and 55% dark chocolate chips 1.4 kg; baking powder, rock salt and vanilla 200 g | 100% eggless. Contains dairy, wheat (gluten) |
| 2. Mini Chocochip Cookies | 150 g jar/pouch — ₹180 | 60 days | Refined wheat flour (maida) 3.8 kg; cultured butter 2.3 kg; caster and brown sugar blend 2.1 kg; mini semi-sweet choco chips 1.6 kg; milk solids, baking soda and vanilla extract 200 g | 100% eggless. Contains dairy, wheat (gluten), soy (lecithin) |
| 3. Delight Chocoflow Cookies | Box of 6 (240 g) — ₹320 | 45 days | Maida and cocoa cookie shell dough 5.8 kg (flour, butter, icing sugar, cocoa); molten dark and milk chocolate ganache core 3.4 kg (couverture chocolate, fresh cream, liquid glucose); sea salt and espresso pinch 800 g | 100% eggless. Contains dairy, wheat (gluten), soy |
| 4. Crunchy Millet Cookies — Mango | 200 g pouch — ₹210 | 60 days | Foxtail and jowar millet flour blend 3.6 kg; unsalted butter 2.2 kg; cane sugar 1.9 kg; freeze-dried Alphonso mango powder and candied mango bits 1.5 kg; custard powder, cardamom and leavening 800 g | 100% eggless. Contains dairy |
| 5. Crunchy Millet Cookies — Butterscotch | 200 g pouch — ₹210 | 60 days | Jowar and bajra millet flour blend 3.5 kg; salted butter 2.3 kg; dark brown sugar 1.8 kg; house-made crunchy cashew-caramel butterscotch nibs 1.7 kg; milk powder, caramel essence and baking soda 700 g | 100% eggless. Contains dairy, tree nuts (cashews) |
| 6. Strawberry Cookies | 200 g pouch — ₹230 | 45 days | Refined wheat flour 3.7 kg; unsalted butter 2.3 kg; icing sugar 2.0 kg; freeze-dried Mahabaleshwar strawberry crush and chunks 1.4 kg; white chocolate bits, beetroot natural colour and vanilla 600 g | 100% eggless. Contains dairy, wheat (gluten) |

## Operations and story
- Founders' story: launched in November 2026 by Meera and Kabir in Visakhapatnam with a single goal: pairing wholesome
  regional grains like ragi, jowar and foxtail millet with indulgent, bakery-style flavours (molten chocoflow centres, real fruit
  crushes and crunchy butterscotch), all crafted 100% eggless with zero artificial preservatives.
- Production and quality: baked daily in temperature-controlled convection deck ovens; every batch rests 12 hours before
  chocolate enrobing or core-filling to lock in crunch and shelf stability.
- Packaging and fulfilment: food-grade, heat-sealed barrier pouches and rigid gift boxes; free shipping on orders above ₹599
  (flat ₹60 below ₹599); dispatched within 24 hours across India.

## Production target (decided 2026-11-18)
- 600 packets a day: 100 packets of each of the six SKUs above.


# Owner requirements (added 2026-11-18)

The owner's own requirements, given while reviewing the first draft board. They add to the Systems Plan and win where the two differ.
Every section needs detailed requirements: the build must not go easy on any feature, including dashboards and workflows that
the chatbot starts or triggers.

## Marketing website, shop front and chatbot
- A chatbot captures all orders and refunds. It runs on a small open-source LLM that is capable of that work.
- The front end presents many of the cookies trending in the market worldwide.
- Our special searches include millet cookies: Ragi Chocolate cookie, Butterscotch Millets cookie, Mango Malt cookie, and so on.
- The website must be as creative as https://human-md.ai — inspired by its look and feel, never copying its text, logo, images or name.
  The harness measures the reference first (`site look https://human-md.ai --out <site dir>`), and the framework choice and brand
  colour follow that look.

## CRM, sales pipeline and customer records
- Every section has detailed requirements: leads, retailers, distributors, follow-ups and the sales pipeline.
- Dashboards for each area.
- Workflows that the chatbot starts or triggers (for example an order or refund captured in chat starts the matching CRM and ERP workflow).

## Vendor onboarding and bidding
- A stock-exchange-style bidding system for raw materials (live bids, not only sealed quotations).
- Vendors build their own profile.
- A test upload page where vendors upload the test reports for the raw materials they supply.
- Scheduled pickup of supplies, or the vendor's own transportation.
- Transportation arranged through the company's EV fleet.

## Payments
- The owner wants the company's own payment system instead of Razorpay ("create my own Razorpay").

## Fleet tracking and routes
- Map-based tracking of every vehicle.
- Maps must be free and must not be Google Maps (Google only if it is free).

## Where it runs (decided 2026-11-19)
- Develop and run everything locally on the owner's Mac first (16 GB RAM, shared with the local model). Deployment is decided later.
- Every service runs on localhost with seed or test data; no public hosting, live payments or real customer data until the owner approves deployment.
- Prefer light services that fit beside the local model; each epic says how to start and stop its part locally.

## Open questions
- What licence does the Reserve Bank of India require to run an in-house payment gateway (payment aggregator), and can a company accept UPI payments directly into its own bank account without one?
- Which small open-source LLM can run an order and refund chatbot reliably on modest hardware, with tool calls into the order system?
- Which free map tiles and libraries (OpenStreetMap, MapLibre, Leaflet) work with Traccar for live vehicle tracking in India, and what are their usage limits?
- Which open-source software can run a live reverse auction (stock-exchange-style bidding) for raw-material suppliers next to ERPNext?
- Which cookies are trending worldwide this year, and which millet cookies are sold in India?
- Should a refund the chatbot captures wait for a person's approval before money is returned?


# Cookie Company Systems Plan

Cookie Company Systems Plan

-

Plan for review · 17 Nov 2026

# Cookie Company Systems Plan

Every piece of software the cookie company needs, built by the stitaP tool harness with the Flint 40B model on open-source foundations. Nothing here is built yet; six decisions at the end decide how it starts.

Factory: Auto Nagar
Delivery area: Andhra Pradesh + Telangana
400 packets a day: 100 each of chocolate, vanilla, badam, milk
Electric fleet for raw materials and cookies

## Seven systems, one backbone

Building seven separate systems means seven places for the same customer, product and order. The plan puts one business system (ERPNext) at the centre, as the single record of products, recipes, stock, vendors, customers, orders and money, and connects the rest to it.

Need | Open-source foundation | License | What it covers |

Marketing website | The harness's site pipeline, a front-end pack Flint chooses (Astro, Nuxt UI or Next.js) and the Payload CMS | MIT | Cookie range, flavours, ingredients and sourcing story, where to buy. Already working: the toy-crafts site was built this way today. |

Business backbone (ERP) | ERPNext with the India Compliance app | GPL-3.0 | Items, a recipe (bill of materials) per cookie, the daily production plan, raw-material stock with batches and expiry dates, purchase, sales, invoices, GST e-invoice and e-way bill, accounts. |

CRM | ERPNext CRM (Twenty if a separate, more modern CRM is wanted) | GPL-3.0 (Twenty: AGPL-3.0) | Leads, retailers and distributors, follow-ups, sales pipeline. Keeping it inside ERPNext means a customer exists once. |

Vendor onboarding and bidding | ERPNext supplier portal with Request for Quotation and Supplier Quotation | GPL-3.0 | Vendors register, send sealed quotes for each raw-material request, the comparison report picks the winner, the award becomes a purchase order. A live reverse auction would be a small harness-built add-on. |

E-commerce | Medusa v2 with a Razorpay payment plugin | MIT | Online shop with UPI (Razorpay's UPI Intent flow), cards and net banking; each paid order becomes a sales order in ERPNext. |

Fleet tracking | Traccar server, with the Traccar Client app on drivers' phones or GPS units in the vans | Apache-2.0 | Live map of every electric vehicle, trip history, geofences (factory, vendor pickup points, delivery points), alerts. |

EV route planning | VROOM route optimiser on OSRM roads (OpenStreetMap data for AP and Telangana) | BSD-2-Clause | Daily routes that combine raw-material pickups and cookie deliveries in the same vans, within each vehicle's battery range and load. |

## How an order moves through it

flowchart LR
W[Marketing site
Payload CMS] --> S[Online shop
Medusa + Razorpay]
S -->|paid order| E[ERPNext
orders, recipes, stock,
GST invoices, CRM]
V[Vendors] -->|sealed quotes| E
E -->|purchase order:
pickup job| R[Route planner
VROOM + OSRM]
E -->|delivery trip| R
R -->|routes per EV| T[Traccar
live fleet tracking]
T -->|arrived / delivered| E
E -->|retailer and customer history| C[CRM in ERPNext]

The arrows between systems are small bridge services that the harness provides as a pack: order to sales order, purchase order to pickup job, delivery trip to route, vehicle position to delivery status. Flint configures them; it does not write them.

## What the harness needs before it can build this

The toy-crafts site showed what works for a 40B local model: the harness does the installing, wiring and checking, and Flint fills schema-checked data. The same pattern extends to the whole company. My part is to add these to the harness and fix what breaks; the harness and Flint do the building.

### New packs in the template catalog

- `erp-erpnext`: ERPNext and India Compliance through the official Docker setup, pinned versions.

- `fleet-traccar`: Traccar server with a database, pinned, plus driver-app setup instructions.

- `shop-medusa`: Medusa v2 with the Razorpay plugin (test mode first) and a storefront pack.

- `routing-vroom-osrm`: VROOM and OSRM with the Southern India OpenStreetMap extract cut to AP and Telangana.

- `bridges`: the four bridge services above, configured from a file.

### New harness tools, each with checked inputs

- `erpnext`: create and read records (items, recipes, suppliers, quotation requests, customers, vehicles) with a schema per record type.

- `traccar`: vehicles, drivers, geofences and alerts.

- `medusa`: products, flavours, prices in INR, shipping options.

- `route_plan`: turn the day's pickups and deliveries into one route per vehicle.

### A business pipeline like the site pipeline

`harness business build company.md` reads one company spec, makes a board with one card per setup step, has Flint fill each step's data into a schema, pushes it through the tools, reads it back to check it, and writes a report with the same self-diagnosis the site publish now has. The finish line is an end-to-end test: a test-mode web order is paid, appears in ERPNext, is added to the next production plan, gets a delivery trip and a route, and the assigned vehicle's tracker reports the delivery.

## Who does what

### Flint (through the harness)

- Website and product copy from sourced facts
- Product, flavour and recipe records from your recipes
- Quotation-request texts for each raw material
- Geofences from the addresses you give
- CRM stages and follow-up templates
- The stack choice for the website

### The harness

- Installs and pins every system on the server
- Pushes data, reads it back, checks it
- Runs the bridges and route planning
- Browser-checks every screen it builds
- Reports advisories and diagnoses failures

### You two (real data Flint must not invent)

- Recipes: ingredient quantity per packet, packet weight, price
- GSTIN, FSSAI licence number, organic certificate if any
- Vendor list with materials and contacts
- Vehicles: plate, model, battery range, load
- Drivers' phones or GPS units
- Retailers and distributors with addresses
- The brand name

## Before anything says "organic"

FSSAI is actively enforcing food claims in 2026. "Organic" on a product, label or website needs NPOP or PGS certification and FSSAI organic endorsement; the Jaivik Bharat logo needs both. "100% organic" claims are under a regulator crackdown. Until certificates are in hand, the website should say "made with natural ingredients" and name the actual ingredients, and the harness will flag any "organic" claim without a certificate on file. The FSSAI licence number goes on every product page. Tracking drivers' phones also needs their written consent under India's data protection law.

## Order of work

Phase | What gets built | Done when |

0. Server | A server reached over SSH, Docker on it, the harness's SSH terminal backend pointed at it | The harness runs a check command on the server inside its sandbox rules |

1. Website | Marketing site with the cookie range, through the existing site pipeline and CMS | All pages pass, no unsupported "organic" claim |

2. Backbone | ERPNext with GST, the four cookies, their recipes, daily plan for 400 packets | A day's production plan lists the raw materials needed |

3. Vendors | Supplier portal, registration, quotation requests per raw material | A test vendor submits a quote and the award becomes a purchase order |

4. Fleet | Traccar, vehicles, geofences, route planning for AP and Telangana | A test phone shows on the map and a planned route respects battery range |

5. Shop | Medusa storefront, Razorpay in test mode, order bridge | A test UPI payment creates a sales order in ERPNext |

6. Whole flow | CRM stages, all bridges, the end-to-end test | Order → production → route → tracked delivery, automatically |

Each phase starts with harness work (packs and tools), then a harness run with Flint, then fixes from the harness's own report. Phase 1 can start now; phases 2 to 6 need the server.

## Six decisions to start

### 1. Where the systems run

This Mac has no Docker, 30 GB free disk, and Flint uses about 10 of its 16 GB. ERPNext, Traccar, Medusa, the CMS and route planning together need roughly 8 to 16 GB of RAM running all day. Recommended: a server in India (a VPS or a small office machine with 16 GB), driven by the harness over SSH while Flint stays on the Mac.

### 2. GPL-licensed software

The harness catalog so far takes only permissive licenses. ERPNext is GPL-3.0. Running it for your own company carries no obligation to publish anything; it matters only if you distribute modified copies. Recommended: allow GPL for in-house systems.

### 3. How vendors bid

Sealed quotes (each vendor sends one price per request, the lowest qualified wins) are built into ERPNext. A live reverse auction, where vendors see the best price and undercut it, needs a small add-on. Recommended: sealed quotes first.

### 4. Trackers in the vans

The free Traccar Client app on each driver's phone works today; dedicated GPS units cost money but keep tracking when a phone is off. Recommended: phones to start, units later for the vans that run long routes.

### 5. Payments

Razorpay has Medusa plugins with UPI, cards and net banking. Everything is built and tested in Razorpay test mode; going live needs your own Razorpay account and KYC.

### 6. The brand name

The website, shop, invoices and vendor portal all carry it.

## Sources

[Traccar Client (Apache-2.0)](https://github.com/traccar/traccar-client) ·
[Traccar Client](https://www.traccar.org/client/) ·
[Traccar memory on Cloudron](https://www.cloudron.io/store/org.traccar.cloudronapp.html) ·
[ERPNext India GST help](https://docs.frappe.io/erpnext/india-gst-help.md) ·
[E-invoicing rules 2026](https://tallysolutions.com/accounting/e-invoicing-rules-in-india/) ·
[Open-source CRM benchmark 2026](https://marmelab.com/blog/2026/01/09/open-source-crm-benchmark-2026.html) ·
[Open-source CRM needs](https://selfhost.dev/blog/best-open-source-crm-2026/) ·
[Medusa, Saleor, Vendure 2026](https://www.pkgpulse.com/guides/medusa-vs-saleor-vs-vendure-headless-ecommerce-2026) ·
[Medusa Razorpay plugin](https://github.com/SGFGOV/medusa-payment-plugins) ·
[Razorpay UPI](https://razorpay.com/docs/payments/payment-methods/upi.md) ·
[VROOM and openrouteservice](https://heigit.org/solve-routing-optimization-with-vroom-openrouteservice/) ·
[Odoo RFQ reviews](https://www.rfp.wiki/vendors/odoo-purchaserfq-module) ·
[OpenProcurement toolkit](https://www.quintagroup.com/services/e-procurement/openprocurement-toolkit) ·
[FSSAI claims enforcement](https://india-briefing.com/news/fssai-food-claims-enforcement-organic-vegan-health-marketplace-45631.html) ·
[FSSAI and "100% organic"](https://corpbiz.io/learning/fssai-bans-100-percent-organic-claims/) ·
[Jaivik Bharat logo enforcement](https://www.freepressjournal.in/amp/india/fssai-cracks-down-on-dabur-india-bars-sale-of-food-products-carrying-misleading-100-claims-flags-organic-labelling-violations)