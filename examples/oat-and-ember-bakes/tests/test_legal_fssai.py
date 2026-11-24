"""US01510: FSSAI pending legal handling tests."""

import json
import os
import re

import pytest

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FSSAI_JSON = os.path.join(
    PACK_ROOT, "erpnext", "legal", "fssai.json"
)
TEMPLATES = {
    "public": os.path.join(PACK_ROOT, "templates", "public", "fssai.html"),
    "labels": os.path.join(PACK_ROOT, "templates", "labels", "fssai.html"),
    "invoices": os.path.join(PACK_ROOT, "templates", "invoices", "fssai.html"),
}


def load_fssai_config() -> dict:
    with open(FSSAI_JSON, "r", encoding="utf-8") as fh:
        return json.load(fh)["fssai"]


def test_fssai_status_field_is_pending() -> None:
    cfg = load_fssai_config()
    assert cfg["licenceStatus"] == "pending"
    assert cfg["licenceNumber"] == "10000000000000"


def test_pending_handling_flags() -> None:
    cfg = load_fssai_config()
    pending = cfg["pendingHandling"]
    assert pending["showPlaceholder"] is True
    assert pending["blockClaims"] is True
    assert pending["blockOrganicClaims"] is True
    assert pending["block100PercentOrganicClaims"] is True
    assert pending["requiredOnLabel"] is True
    assert pending["requiredOnInvoice"] is True
    assert pending["requiredOnPublicPage"] is True


def test_legal_placeholder_content_per_template() -> None:
    cfg = load_fssai_config()
    expected_messages = {
        "public": cfg["publicPageMessage"],
        "labels": cfg["labelMessage"],
        "invoices": cfg["invoiceMessage"],
    }
    for scope, message in expected_messages.items():
        with open(TEMPLATES[scope], "r", encoding="utf-8") as fh:
            html = fh.read()
        assert message in html, f"{scope} template missing pending message: {message}"
        assert "pending confirmation" in html
        assert "data-fssai-licence-pending" in html


def test_no_false_compliance_claim_in_templates() -> None:
    for scope, path in TEMPLATES.items():
        with open(path, "r", encoding="utf-8") as fh:
            html = fh.read()
        assert "100% organic" not in html.lower()
        assert "organic" not in html.lower() or "natural ingredients" in html.lower()
        assert "confirmed" not in html.lower() or "pending" in html.lower()


def test_organic_fallback_text() -> None:
    cfg = load_fssai_config()
    organic = cfg["organic"]
    assert organic["organicClaimBlockedUntilNpopOrPgs"] is True
    assert organic["jaivikBharatRequiresBoth"] is True
    assert organic["madeWithNaturalIngredientsFallback"] is True
    assert "natural ingredients" in organic["fallbackText"]
