"""US01512: organic jaggery powder claims are gated on the supplier's certificate.

Run by the card's check: `pytest catalog -q`.
"""

from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "erpnext" / "catalog"))

import organic_claims as oc  # noqa: E402

TODAY = date(2026, 11, 22)
VALID = oc.Certificate(status="approved", number="NPOP/2026/0042", scheme="NPOP", expiry_date=TODAY + timedelta(days=200))


def test_catalog_matches_owner_data_and_only_ragi_claims_organic() -> None:
    cat = oc.load_catalog()
    assert [s["sku_id"] for s in cat["skus"]] == [f"SKU-{i:03d}" for i in range(1, 7)]
    ragi = cat["skus"][0]
    assert ragi["name"] == "Ragi Chocolate Cookies" and ragi["mrp_inr"] == 220
    assert [c["ingredient"] for c in ragi["organic_claims"]] == ["organic jaggery powder"]
    assert all(not s["organic_claims"] for s in cat["skus"][1:]), "only Ragi Chocolate uses organic jaggery powder"


def test_pending_certificate_hides_the_claim_today() -> None:
    ragi = oc.load_catalog()["skus"][0]
    label = oc.product_label(ragi, TODAY)
    assert label["badge"] == oc.NATURAL_LABEL
    assert "jaggery powder 1.8 kg" in label["ingredients"]
    assert not any("organic" in i.lower() for i in label["ingredients"])


def test_expired_certificate_hides_the_claim() -> None:
    expired = oc.Certificate(status="approved", number="NPOP/2025/0007", scheme="NPOP", expiry_date=TODAY - timedelta(days=1))
    assert oc.claim_allowed(expired, TODAY) is False
    assert oc.display_ingredient("organic jaggery powder 1.8 kg", False) == "jaggery powder 1.8 kg"


def test_valid_certificate_allows_the_claim_until_its_expiry_day() -> None:
    assert oc.claim_allowed(VALID, TODAY) is True
    assert oc.claim_allowed(VALID, VALID.expiry_date) is True
    assert oc.claim_allowed(VALID, VALID.expiry_date + timedelta(days=1)) is False
    assert oc.display_ingredient("organic jaggery powder 1.8 kg", True) == "organic jaggery powder 1.8 kg"


def test_certificate_needs_npop_or_pgs_and_a_number() -> None:
    assert oc.claim_allowed(oc.Certificate(status="approved", number=None, scheme="NPOP", expiry_date=TODAY), TODAY) is False
    assert oc.claim_allowed(oc.Certificate(status="approved", number="X-1", scheme="other", expiry_date=TODAY), TODAY) is False


def test_admin_override_needs_approver_and_reason_and_is_audited() -> None:
    audit = oc.AuditTrail()
    pending = oc.Certificate(status="pending")
    assert oc.claim_allowed(pending, TODAY, override_reason="certificate received by email", audit=audit, sku_id="SKU-001") is False
    assert oc.claim_allowed(pending, TODAY, override_reason="certificate received by email", approver="compliance owner", audit=audit, sku_id="SKU-001") is True
    assert [e["allowed"] for e in audit.entries] == [False, True]
    assert audit.entries[1]["approver"] == "compliance owner"
    assert audit.entries[1]["reason"].startswith("admin override")


def test_storefront_badge_has_the_same_rule_and_no_react() -> None:
    src = (ROOT / "src" / "components" / "OrganicBadge.tsx").read_text(encoding="utf-8")
    assert "react" not in src.lower().split("*/", 1)[-1], "the project has no React; the badge must not import it"
    assert 'scheme !== "NPOP" && cert.scheme !== "PGS"' in src
    assert "made with natural ingredients" in src
