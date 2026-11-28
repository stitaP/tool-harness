# Aggregator delivery integration plan (Swiggy / Zomato)

US0444 — plan and adapter boundary only. **No live aggregator API calls are
implemented** until the owner provides partner API access.

## Current state

- `src/modules/aggregators.ts` defines the adapter boundary:
  `interface AggregatorAdapter { partner: string; parseOrder(payload: unknown): NormalizedOrder }`
  and `NormalizedOrder { partner, partnerOrderId, lines: { name, qty, priceInr }[], customerName, totalInr }`.
- One sample adapter (`SwiggySampleAdapter`) maps a recorded test payload
  (`SWIGGY_SAMPLE_PAYLOAD`) into a `NormalizedOrder`. A malformed payload
  throws an error naming the missing field.
- Until real access exists, operators enter aggregator orders through the
  manual entry screen (`apps/console/public/owner/app.js`), which reuses the
  customer delivery order creation flow (`placeOnlineOrder` with
  `type: "delivery"` in `src/modules/online-orders.ts`).

## Owner inputs required (TODO_OWNER — asked on ticket US0444)

1. Which partners: **Swiggy, Zomato, or both?** (TODO_OWNER)
2. Does the owner have **aggregator partner API access** (partner portal
   account, API credentials, webhook signing secret)? (TODO_OWNER)
3. Manual order entry requirements and **commission/fee handling**
   decisions — how aggregator commission is recorded against each order.
   (TODO_OWNER)

## Partner API steps (once access is provided)

1. Create a partner developer account on the Swiggy / Zomato partner
   portal and register the restaurant's store(s); note the store IDs.
2. Obtain API credentials (client id / secret or OAuth tokens) and the
   webhook signing secret; store them outside the repo (environment /
   secret manager), never in `data/`.
3. Implement one `AggregatorAdapter` per partner behind the existing
   interface: `parseOrder(payload)` maps the partner's order webhook
   payload into a `NormalizedOrder`, throwing with the field name on a
   malformed payload.
4. Add a webhook endpoint per partner (owner role only, session checked
   through `apps/console/auth.mjs`: no session → 401, wrong role → 403)
   that verifies the signature, calls `parseOrder`, and creates the order
   through the same delivery flow as manual entry.
5. Publish `order.created` over the SSE channel (`SSEManager.publishJson`
   from `src/modules/events.ts`) with the record id and an ISO `at` for
   every accepted aggregator order.
6. Record commission/fees per the owner's decision above; keep one module
   per `data/*.json(l)` file with write-to-temp-then-rename and a per-file
   in-process lock for read-modify-write.

## Compatibility requirements

- Node.js ES modules on `node:http`; TypeScript in `src/modules/`; tests
  with `node --test`. No new frameworks or ORMs.
- Adapter payloads are validated defensively: every required field is
  checked and a missing/invalid field throws naming that field.
- Manual entry stays available even after live integration, as the
  fallback when a webhook is not configured or fails.
