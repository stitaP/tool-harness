# Example projects

Projects built end to end by the tool harness (kanban board + local models), kept here as worked examples.
Names, contact details, addresses and registration numbers are fictional. Third-party repositories the design step cloned for research (`.stitap/design/*/prior-art/`) are left out.

| Project | What the harness built |
|---|---|
| [oat-and-ember-bakes](oat-and-ember-bakes/) | A cookie company in Visakhapatnam run by founders Meera and Kabir: catalogue and SKUs, legal/GST/FSSAI placeholders, ERPNext packs, CRM, support tickets, refunds, UPI payments, an EV delivery fleet with VROOM/OSRM route planning, an owner console with installable team apps per role, a customer shop app (cart, UPI/Paytm QR, payment-screenshot OCR for the UTR, free order updates, one timeline per order), video episodes and tutorials. |
| [dineflow](dineflow/) | A restaurant POS and operations product for a fictional restaurant: tables and billing, KOTs and the kitchen display with cook allotment, waiter phone app, online orders with delivery radius and rider GPS, UPI test payments, stock and recipes, wait-time and day-close reports, an owner dashboard with live updates. 52 board cards, 388 tests; the end-to-end and tutorial cards were still running at this snapshot. |
| [india-toy-crafts](india-toy-crafts/) | A static, offline information site on India's handicraft toy industries (crafts, clusters, GI status, sector facts), every fact researched on the web with its source. |
| [prakrit-tattva](prakrit-tattva/) | A storefront for a fictional natural-products brand, then a stateless REST API, an admin console for staff and customer users, a CRM for stock and orders, and a support portal. |
| [swarm-apps](swarm-apps/) | Apps built by the agent swarm (`kanban swarm build`, [docs/swarm.md](../docs/swarm.md)): GridSight (spreadsheets, dashboards, built-in ML and a fractal insight map), a snapshot taken while the swarm was building it, with its swarm timeline in `.stitap/swarm.jsonl`; and the design docs of the next ten apps (API portal, documents and slides, screen capture and video editing, marketplace, goods transport, weather-based harvesting, a source-grounded research notebook, an ad-free search engine, a small social network, and a mesh chat app). |

## How the harness reuses them

The board reads every project here as a source of ready tools. When a card in another project needs something an
example already built (Traccar tracking, UPI QR and Paytm status checks, screenshot UTR OCR, VROOM/OSRM route plans,
order updates, refunds …), the card's prompt lists that file or service pack under READY TOOLS, with the card that built
it and its check, and the worker copies and adapts it instead of rebuilding it. See
[docs/capabilities.md](../docs/capabilities.md#example-projects-learning-from-finished-work).

## Running an example

```bash
cd examples/oat-and-ember-bakes
npm install
node --test tests/*.test.ts harness/e2e/*.test.ts
node apps/console/server.mjs --port 4500   # console at /, shop app at /shop/
```

The screenshot OCR service needs its own setup (`apps/console/SHOP.md`). The board history behind each feature is in
`.stitap/` (design notes, capabilities harvested from finished cards).
