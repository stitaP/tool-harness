# Example projects

Projects built end to end by the tool harness (kanban board + local models), kept here as worked examples.
Names, contact details, addresses and registration numbers are fictional.

| Project | What the harness built |
|---|---|
| [oat-and-ember-bakes](oat-and-ember-bakes/) | A cookie company in Visakhapatnam run by founders Meera and Kabir: catalogue and SKUs, legal/GST/FSSAI placeholders, ERPNext packs, CRM, support tickets, refunds, UPI payments, an EV delivery fleet with VROOM/OSRM route planning, an owner console with installable team apps per role, a customer shop app (cart, UPI/Paytm QR, payment-screenshot OCR for the UTR, free order updates, one timeline per order), video episodes and tutorials. |

## How the harness reuses them

The board reads every project here as a source of ready tools. When a card in another project needs something an
example already built (Traccar tracking, UPI QR and Paytm status checks, screenshot UTR OCR, VROOM/OSRM route plans,
order updates, refunds …), the card's prompt lists that file or service pack under READY TOOLS, with the card that built
it and its check, and the worker copies and adapts it instead of rebuilding it. See
[docs/capabilities.md](https://stitap.github.io/tool-harness/guides/#capabilities/example-projects-learning-from-finished-work).

## Running an example

```bash
cd examples/oat-and-ember-bakes
npm install
node --test tests/*.test.ts harness/e2e/*.test.ts
node apps/console/server.mjs --port 4500   # console at /, shop app at /shop/
```

The screenshot OCR service needs its own setup (`apps/console/SHOP.md`). The board history behind each feature is in
`.stitap/` (design notes, capabilities harvested from finished cards).
