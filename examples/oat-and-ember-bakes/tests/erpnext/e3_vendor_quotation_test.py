"""US0161 — run by the card's check: python3 -m pytest tests/erpnext/e3_vendor_quotation_test.py -q"""

import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "erpnext" / "vendor"))
import sealed_quotes as sq  # noqa: E402

T0 = datetime(2026, 11, 22, 9, 0)
CLOSE = T0 + timedelta(hours=4)


def new_request(store, rid="QR-TEST-001"):
    return store.create(sq.QuotationRequest(rid, "Sprouted ragi flour", 500, CLOSE))


def test_three_quotes_lowest_qualified_wins_and_becomes_a_purchase_order():
    store = sq.Store()
    r = new_request(store)
    for v, p in (("Vendor A", 10), ("Vendor B", 9), ("Vendor C", 8)):
        r.submit(v, p, prequalified=True, now=T0)
    assert r.visible_prices(T0 + timedelta(hours=1)) == {}, "sealed until close"
    assert r.close(CLOSE) == "Awarded"
    assert r.award["supplier"] == "Vendor C"
    assert r.award["items"][0] == {"item": "Sprouted ragi flour", "qty_kg": 500, "rate_inr": 8, "amount_inr": 4000}
    assert r.visible_prices(CLOSE) == {"Vendor A": 10, "Vendor B": 9, "Vendor C": 8}


def test_a_tie_at_the_lowest_price_waits_for_the_owner():
    r = new_request(sq.Store())
    r.submit("Vendor A", 9, prequalified=True, now=T0)
    r.submit("Vendor B", 9, prequalified=True, now=T0)
    assert r.close(CLOSE) == "Tie - owner decision"
    assert r.award is None


def test_an_unqualified_cheaper_vendor_cannot_win():
    r = new_request(sq.Store())
    r.submit("Vendor A", 9, prequalified=True, now=T0)
    r.submit("Vendor B", 7, prequalified=False, now=T0)
    assert r.close(CLOSE) == "Awarded" and r.award["supplier"] == "Vendor A"


def test_one_sealed_price_per_vendor_and_none_after_close():
    r = new_request(sq.Store())
    r.submit("Vendor A", 9, prequalified=True, now=T0)
    with pytest.raises(ValueError, match="already sent"):
        r.submit("Vendor A", 8, prequalified=True, now=T0)
    with pytest.raises(ValueError, match="closed"):
        r.submit("Vendor B", 8, prequalified=True, now=CLOSE)
    with pytest.raises(ValueError, match="still open"):
        new_request(sq.Store(), "QR-2").close(T0)


def test_delete_removes_the_test_request_quotes_and_purchase_order():
    store = sq.Store()
    r = new_request(store)
    r.submit("Vendor C", 8, prequalified=True, now=T0)
    r.close(CLOSE)
    store.delete("QR-TEST-001")
    assert "QR-TEST-001" not in store.requests


def test_doctype_definitions_exist_with_the_needed_fields():
    import json
    qr = json.loads((ROOT / "erpnext/vendor/doctype/quotation_request.json").read_text())
    sqd = json.loads((ROOT / "erpnext/vendor/doctype/supplier_quotation.json").read_text())
    assert {f["fieldname"] for f in qr["fields"]} >= {"item", "quantity_kg", "closes_at", "require_prequalification", "status"}
    assert {f["fieldname"] for f in sqd["fields"]} >= {"quotation_request", "supplier", "price_per_kg_inr", "prequalified"}
