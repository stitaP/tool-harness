"""Shared pytest fixtures for the CRM workflow tests."""

import json
from pathlib import Path

import pytest

CRM_DIR = Path(__file__).resolve().parent.parent.parent / "erpnext" / "crm"


@pytest.fixture
def load_crm_doctype():
    """Load a CRM doctype JSON file from erpnext/crm."""

    def _load(name: str) -> dict:
        path = CRM_DIR / f"{name}.json"
        assert path.exists(), f"missing CRM doctype file: {path}"
        with path.open() as fh:
            return json.load(fh)

    return _load
