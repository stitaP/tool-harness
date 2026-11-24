# Medusa v2 shop harness pack (US0153)

Status: Medusa v2 shop harness pack for the Oat & Ember Bakes online shop.

- Medusa server image pinned to `medusa/medusa:2.0.0` (Medusa v2) in `docker-compose.yml`.
- PostgreSQL 16 and Redis 7 for the harness database/cache.
- Medusa admin API exposed on host port 8050.

## Payment: Razorpay plugin in test mode

- The Medusa Razorpay payment plugin is installed in TEST mode only for this harness build.
- No live payment mode is enabled in the test build.
- Test checkout (Razorpay test UPI / card / net banking) can run against the Medusa store.
- Each paid order becomes a sales order in ERPNext (ERPNext remains the single source of truth for money).

## Owner inputs still needed (TODO_OWNER)

- Medusa version to pin beyond `2.0.0` (starting from v2; owner to confirm exact version).
- Razorpay test mode credentials or test API keys for the Medusa Razorpay plugin.
- Razorpay live account and KYC status for later (not for the test build).
- Product flavours, prices in INR, and shipping options for the owner-approved cookie catalog.
- Owner-approved cookie catalog details from earlier epics (US0143).

## Store readiness check

Run:

    python3 harness/tools/medusa/check_store.py

The check exits 0 only when all hard checks pass.
