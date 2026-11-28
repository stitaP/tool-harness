# Prior art for Oat & Ember Bakes MVP

Free-licensed repositories that already do part of this. They were downloaded read-only (shallow clone); nothing in them was run.

## jettbrains/-L- — SKIP
https://github.com/jettbrains/-L- · GPL-3.0 · 171★ · last push 2021-08-18 · ? · local copy: .stitap/design/design-2026-11-18/prior-art/jettbrains__-L-

The repository is not a useful starting point for the Oat & Ember Bakes MVP. Its only content is a stale W3C Strategic Highlights document from 2019 under GPL-3.0, with no code, no bakery requirements, and no relevance to the proposed stack of GST, FSSAI, Razorpay, ERPNext, Traccar, OpenStreetMap, MapLibre, Leaflet, or small open-source LLM workflows. The mismatched domain, stale documentation, and lack of implementation make it a poor foundation.

How to use it: Do not fork, depend on, or build from this repository; use it as a reference only if needed for generic W3C or documentation formatting, and otherwise skip it for the Oat & Ember Bakes MVP.

Already does:
- No relevant Oat & Ember requirement is already covered by this repository.

Missing:
- The bakery catalog, brand and legal data, production, CRM, shop, payments, vendor bidding, fleet tracking, chatbot workflows, and dashboards are not covered.
- The stack, code, tests, and current maintenance state are not covered.

Risks:
- License compatibility risk due to GPL-3.0 if mixed with proprietary or differently licensed components.
- Maintenance risk because the last push appears stale and the repository is documentation-heavy rather than code-heavy.
- Quality risk because there is no meaningful implementation to assess or extend.
- Stack risk because the repository content is entirely unrelated to the planned bakery management system.
- GPL-3.0 is copyleft: code copied from it brings its license terms with it (derived work must stay under GPL-3.0).

## amankrmj09/Blu_s_Bakery — SKIP
https://github.com/amankrmj09/Blu_s_Bakery · Apache-2.0 · 5★ · last push 2026-08-19 · ? · local copy: .stitap/design/design-2026-11-18/prior-art/amankrmj09__Blu_s_Bakery

The repo is primarily a React frontend/admin UI for a generic bakery microservice platform, not a usable starting point for our stricter bakery-specific MVP. Its Spring Boot/Kafka/AWS architecture and generic e-commerce scope do not match our required GST, FSSAI, Razorpay, ERPNext, fleet, LLM, and production baking workflows.

How to use it: Treat it only as a visual/admin UI reference for bakery storefront and admin screens, then build the MVP on our required stack rather than forking it.

Already does:
- Basic bakery storefront pages such as home, menu, product details, cart, checkout, orders, profile, addresses, and admin product/category/order management

Missing:
- GST/FSSAI compliance, 10 kg dough batch recipes, SKU-specific shelf life and allergens, small open-source LLM chatbot order/refund capture, stock-exchange-style vendor bidding, EV fleet tracking, pro…

Risks:
- Maintenance risk from a half-finished or fragmented microservice monorepo, quality risk from generic implementation, stack risk from mismatched Java/Spring/Kafka/AWS setup versus our required Node/Re…

## NiralPatel-15/Online-Bakery-Management — REFERENCE
https://github.com/NiralPatel-15/Online-Bakery-Management · MIT · 3★ · last push 2025-07-30 · JavaScript · local copy: .stitap/design/design-2026-11-18/prior-art/NiralPatel-15__Online-Bakery-Management

The repo is a basic PHP/JS bakery management app with product, cart, inventory, and order features, but its stack and scope are far narrower than the Oat & Ember MVP requirements. It is useful only as a rough starting point for simple bakery CRUD patterns, not as a foundation for the complex GST, FSSAI, ERP, payments, vendor, fleet, or chatbot workflows.

How to use it: Use it only as a reference for simple bakery product CRUD and order management patterns, then build the Oat & Ember MVP primarily on the specified stack rather than forking it.

Already does:
- Simple bakery product management with add/edit/delete capability
- Basic cart and checkout flow for a small bakery
- Order tracking and admin order management screens
- Contact form and basic customer communication structure
- Open-source MIT license that permits reuse with attribution

Missing:
- No GST, FSSAI, GSTIN validation, or compliance workflow handling
- No Razorpay or payment integration
- No ERPNext manufacturing, 10 kg dough batch, recipe, or production planning logic
- No CRM lead/retailer/distributor pipeline or sales dashboard
- No stock-exchange-style live raw material bidding system
- No vendor profiles, test report uploads, or procurement workflow
- No EV fleet tracking or transportation scheduling
- No small open-source LLM chatbot for capturing orders/refunds and triggering workflows
- No dietary/allergen, shelf-life, pack-size, MRP incl. GST, or six-SKU cookie catalog management
- No millet/travel cookie special search or trending worldwide cookie presentation
- No founders, brand, legal entity, address, support, or compliance pages as required

Risks:
- Maintenance risk from a small 3-star project with limited documentation and likely incomplete implementation
- Quality risk from basic PHP/MySQL patterns and Bootstrap-era frontend rather than modern maintainable architecture
- Stack risk because the repo does not align with the required GST, Razorpay, ERPNext, Traccar, MapLibre, LLM, and cloud-native workflow stack
- License risk is low because MIT, but attribution and reuse constraints still apply
