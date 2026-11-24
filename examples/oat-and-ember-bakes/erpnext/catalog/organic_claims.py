"""US01512: organic claim gating for the catalog (ERPNext side).

Owner rule (spec line 11): "Organic jaggery powder" may only be called organic on packs and the site once the
supplier's organic certificate is on file. A claim is allowed only while the certificate is approved and not expired;
until then the ingredient is shown without the word "organic" and the product says "made with natural ingredients".
An admin may approve an exception only with a recorded reason; every decision is written to the audit trail.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

CATALOG_JSON = Path(__file__).resolve().parent / "skus.json"
NATURAL_LABEL = "made with natural ingredients"


@dataclass(frozen=True)
class Certificate:
    status: str  # "pending" | "approved" | "expired" | "revoked"
    number: str | None = None
    scheme: str | None = None  # NPOP or PGS (spec: organic claims need NPOP or PGS certification)
    expiry_date: date | None = None


@dataclass
class AuditTrail:
    entries: list[dict] = field(default_factory=list)

    def record(self, **entry) -> None:
        self.entries.append(entry)


def certificate_valid(cert: Certificate | None, today: date) -> bool:
    """Approved, numbered, under NPOP or PGS, and not past its expiry date."""
    if cert is None or cert.status != "approved" or not cert.number or cert.expiry_date is None:
        return False
    if cert.scheme not in ("NPOP", "PGS"):
        return False
    return cert.expiry_date >= today


def claim_allowed(cert: Certificate | None, today: date, *, override_reason: str | None = None,
                  approver: str | None = None, audit: AuditTrail | None = None, sku_id: str = "") -> bool:
    """Whether the organic claim may be shown; an admin override needs both an approver and a reason."""
    valid = certificate_valid(cert, today)
    override = bool(override_reason and approver) and not valid
    allowed = valid or override
    if audit is not None:
        audit.record(sku_id=sku_id, date=today.isoformat(), allowed=allowed,
                     reason="valid certificate" if valid else ("admin override: " + override_reason) if override else "no valid certificate",
                     approver=approver if override else None,
                     certificate_status=cert.status if cert else None)
    return allowed


def display_ingredient(ingredient: str, allowed: bool) -> str:
    """The ingredient as shown on packs and the site: without "organic" until the claim is allowed."""
    if allowed:
        return ingredient
    return re.sub(r"\borganic\s+", "", ingredient, flags=re.IGNORECASE).strip()


def certificate_from_json(raw: dict | None) -> Certificate | None:
    if not raw:
        return None
    exp = raw.get("expiry_date")
    return Certificate(status=raw.get("status", "pending"), number=raw.get("number"), scheme=raw.get("scheme"),
                       expiry_date=date.fromisoformat(exp) if exp else None)


def load_catalog(path: Path = CATALOG_JSON) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def product_label(sku: dict, today: date, audit: AuditTrail | None = None) -> dict:
    """What a pack or product page may say: badge text and the ingredient names."""
    claims = sku.get("organic_claims", [])
    allowed = {c["ingredient"]: claim_allowed(certificate_from_json(c.get("certificate")), today, audit=audit, sku_id=sku["sku_id"]) for c in claims}
    shown = []
    for ing in sku["ingredients_per_10kg_batch"]:
        claim = next((c for c in allowed if ing.lower().startswith(c.lower())), None)
        shown.append(display_ingredient(ing, allowed[claim]) if claim else ing)
    organic_badge = bool(claims) and all(allowed.values())
    return {"sku_id": sku["sku_id"], "badge": "organic" if organic_badge else NATURAL_LABEL, "ingredients": shown}
