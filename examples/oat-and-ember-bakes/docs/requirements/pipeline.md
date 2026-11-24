# Requirements: Sales pipeline, CRM and follow-ups (US0158)

Source: `.stitap/design/design-2026-11-18/source.md` (design this board was
made from) and `design/owner-requirements.md` (owner requirements added
2026-11-18).

Epic: MF015 Harness tool and business build setup (E2: Harness tool and
business build setup).

Status: DRAFT — pending owner review (see ticket US0158 inputs needed from
the owner).

## Requirement areas

### 1. Leads

- REQ-PM-01: Capture a lead from every channel the chatbot and marketing
  site use (web chat, walk-in, referral, social).
- REQ-PM-02: Record lead source, initial interest (which cookie or
  product), contact details and consent state.
- REQ-PM-03: Qualify leads into the sales pipeline stages (see
  REQ-PM-11) with an owner-decided scoring basis.

### 2. Retailers

- REQ-PM-04: Register a retailer (store, cafe or distributor) with legal
  entity, address, GSTIN and contact details.
- REQ-PM-05: Attach the retailer to the lead that produced it and to the
  products it may stock.
- REQ-PM-06: Track retailer onboarding status (prospect, onboarded,
  active, paused, inactive).

### 3. Distributors

- REQ-PM-07: Register a distributor with territory, contact details and
  credit terms.
- REQ-PM-08: Track distributor fulfilment commitments and stock
  availability per product.

### 4. Follow-ups

- REQ-PM-09: Schedule and record follow-ups (call, WhatsApp, visit) against
  a lead or retailer.
- REQ-PM-10: Follow-ups are due-date driven and visible on the dashboard.

### 5. Sales pipeline

- REQ-PM-11: Sales pipeline stages: lead -> qualified -> proposal -> order
  -> fulfilled (owner may reorder or rename).
- REQ-PM-12: Every pipeline movement is logged with actor, timestamp and
  source (chatbot, owner, system).

## Traceability

| Requirement | Area | Maps to story or decision |
| --- | --- | --- |
| REQ-PM-01 | Leads | US0157 (lead capture workflows) |
| REQ-PM-02 | Leads | US0157 |
| REQ-PM-03 | Leads | US0157, owner-approved scoring decision (TODO_OWNER) |
| REQ-PM-04 | Retailers | US0157 |
| REQ-PM-05 | Retailers | US0157 |
| REQ-PM-06 | Retailers | US0157, owner decision (TODO_OWNER) |
| REQ-PM-07 | Distributors | US0157 |
| REQ-PM-08 | Distributors | US0157, owner decision (TODO_OWNER) |
| REQ-PM-09 | Follow-ups | US0157, US0158 |
| REQ-PM-10 | Follow-ups | US0157, US0158 |
| REQ-PM-11 | Sales pipeline | US0157, US0158 |
| REQ-PM-12 | Sales pipeline | US0157, US0158 |

## Owner inputs needed (TODO_OWNER)

- Owner-approved requirements list for the pipeline areas above.
- Prior approved scope decisions for scoring, onboarding and credit terms.
