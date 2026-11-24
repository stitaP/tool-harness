# Organic Claims Compliance

## Scope

Organic claims for baked goods (for example "organic jaggery powder" used in cookies) are
only valid when the supplier holds a valid organic certificate on file.

## Gating rules

- A product may only be described as "organic" on its pack or on the website once the
  supplier's organic certificate is on file and valid.
- The certificate must be in status `approved` and must not be expired.
- Until a valid certificate is in hand, the site should say "made with natural ingredients"
  and name the actual ingredients (for example "organic jaggery powder").

## Expiry handling

- Expired certificates automatically suppress organic claims.
- TODO_OWNER: supplier organic certificate status and certificate expiry dates for each
  supplier (for example the jaggery supplier) are still required from the owner.

## Admin approval workflow

- The compliance owner may approve an exception for a specific supplier/SKU.
- Admin overrides must be recorded in the audit trail (approver, timestamp, reason).

## Audit trail

- Every organic claim display decision and admin override must be logged with the
  certificate snapshot, the decision, and the auditor.
