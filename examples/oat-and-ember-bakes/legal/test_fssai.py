"""US01510: FSSAI pending legal handling tests."""

import json
from pathlib import Path

import pytest

PACK_ROOT = Path(__file__).resolve().parent.parent
FSSAI_JSON = PACK_ROOT / "erpnext" / "legal" / "fssai.json"
TEMPLATES = {
    "public": PACK_ROOT / "templates" / "public" / "fssai.html",
    "labels": PACK_ROOT / "templates" / "labels" / "fssai.html",
    "invoices": PACK_ROOT / "templates" / "invoices" / "fssai.html",
}


def _load_config() -> dict:
    assert FSSAI_JSON.exists(), f"missing FSSAI legal config: {FSSAI_JSON}"
    with FSSAI_JSON.open(encoding="utf-8") as fh:
        return json.load(fh)["fssai"]


def test_fssai_status_field_is_pending() -> None:
    cfg = _load_config()
    assert cfg["licenceStatus"] == "pending"
    assert cfg["licenceNumber"] == "10000000000000"


def test_pending_handling_flags() -> None:
    cfg = _load_config()
    pending = cfg["pendingHandling"]
    assert pending["showPlaceholder"] is True
    assert pending["blockClaims"] is True
    assert pending["blockOrganicClaims"] is True
    assert pending["block100PercentOrganicClaims"] is True
    assert pending["requiredOnLabel"] is True
    assert pending["requiredOnInvoice"] is True
    assert pending["requiredOnPublicPage"] is True


def test_legal_placeholder_content_per_template() -> None:
    cfg = _load_config()
    expected_messages = {
        "public": cfg["publicPageMessage"],
        "labels": cfg["labelMessage"],
        "invoices": cfg["invoiceMessage"],
    }
    for scope, message in expected_messages.items():
        path = TEMPLATES[scope]
        assert path.exists(), f"missing FSSAI template: {path}"
        html = path.read_text(encoding="utf-8")
        assert message in html, f"{scope} template missing pending message: {message}"
        assert "pending confirmation" in html
        assert 'data-fssai-licence-pending="true"' in html


def test_no_false_compliance_claim_in_templates() -> None:
    for scope, path in TEMPLATES.items():
        html = path.read_text(encoding="utf-8")
        lowered = html.lower()
        assert "100% organic" not in lowered
        assert "organic" not in lowered or "natural ingredients" in lowered
        assert "confirmed" not in lowered or "pending" in lowered


def test_organic_fallback_text() -> None:
    cfg = _load_config()
    organic = cfg["organic"]
    assert organic["organicClaimBlockedUntilNpopOrPgs"] is True
    assert organic["jaivikBharatRequiresBoth"] is True
    assert organic["madeWithNaturalIngredientsFallback"] is True
    assert "natural ingredients" in organic["fallbackText"]
