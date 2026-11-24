# ERPNext India harness pack

Status: ERPNext image `frappe/erpnext:version-16` pinned to the version-16 major release line. India Compliance pinned to `16.3.1` (first supported release on the version-16 line; must be `16.3.1` or later). ERPNext and India Compliance must be on matching version-16 releases; a mismatch fails the check.

Owner inputs still needed (TODO_OWNER): SSH access to an India VPS or small office machine with at least 16 GB RAM; the exact ERPNext and India Compliance versions to pin; whether the site will be on Frappe Cloud or self-hosted, and if self-hosted whether the owner will buy India Compliance API credits; real GSTIN and FSSAI licence number status, or an approved placeholder status.

## Frappe Cloud versus self-hosted

- Frappe Cloud: managed hosting; no self-hosted bench or Docker setup needed.
- Self-hosted: use the Docker Compose setup in `docker-compose.yml` above; the owner must supply SSH access and decide on India Compliance API credits.

## GSTIN and FSSAI licence

- Real GSTIN and FSSAI licence number status, or an explicit placeholder status approved by the owner. Placeholder values are accepted as test data and are never presented as confirmed.

## Site readiness check

Run:

    python3 harness/tools/erpnext/check_site.py

The check exits 0 only when all hard checks pass.
