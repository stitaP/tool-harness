"""US01514: per-SKU production attribute maintenance tests."""

import json
import os

import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKUS_PATH = os.path.join(
    PROJECT_ROOT, "erpnext", "catalog", "skus.json"
)


def _load_skus():
    with open(SKUS_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _gst_rate():
    import sys

    sys.path.insert(0, os.path.join(PROJECT_ROOT, "src"))
    from catalog import CATALOG_GST_RATE

    return CATALOG_GST_RATE


def test_every_sku_has_required_attributes():
    data = _load_skus()
    skus = data.get("skus") or data.get("SKUS") or []
    assert len(skus) > 0, "skus.json must list at least one SKU"
    for sku in skus:
        for key in (
            "sku_id",
            "name",
            "pack",
            "mrp_inr",
            "shelf_life_days",
            "ingredients_per_10kg_batch",
            "dietary_and_allergens",
        ):
            assert key in sku, f"SKU {sku.get('sku_id')} missing attribute {key}"


def test_mrp_includes_18_percent_gst():
    data = _load_skus()
    skus = data.get("skus") or data.get("SKUS") or []
    gst = _gst_rate()
    assert gst == pytest.approx(0.18)
    for sku in skus:
        mrp = sku["mrp_inr"]
        expected_inclusive = round(mrp * (1 + gst), 2)
        assert mrp == pytest.approx(expected_inclusive, abs=0.01), (
            f"SKU {sku['sku_id']} MRP {mrp} should include 18% GST (expected {expected_inclusive})"
        )


def test_allergen_capture_for_sku():
    data = _load_skus()
    skus = data.get("skus") or data.get("SKUS") or []
    dairy_free = [s for s in skus if "dairy" not in (s.get("dietary_and_allergens") or "").lower()]
    eggless_all = [s for s in skus if "eggless" in (s.get("dietary_and_allergens") or "").lower()]
    assert len(dairy_free) > 0, "Allergen data should be captured per SKU"
    assert len(eggless_all) > 0, "Dietary data should be captured per SKU"
