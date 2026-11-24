"""US01515: daily production packaging and fulfilment target tests."""

import json
import os

import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAILY_TARGETS_PATH = os.path.join(PROJECT_ROOT, "erpnext", "production", "daily_targets.json")


def _load_daily_targets():
    with open(DAILY_TARGETS_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _target():
    data = _load_daily_targets()
    return data.get("daily_production_target") or data.get("daily_target") or {}


def test_daily_production_target_supports_600_packets_per_day():
    assert _target().get("packets_per_day") == 600


def test_per_sku_target_supports_100_packets_per_sku():
    assert _target().get("per_sku_packets") == 100


def test_tracking_records_created():
    data = _load_daily_targets()
    tracking = data.get("tracking") or {}
    assert tracking.get("daily_actual_packets") is not None
    assert tracking.get("dispatched_packets") is not None
    assert tracking.get("defect_packets") is not None
    assert tracking.get("variance_packets") is not None
