"""Shared pytest fixtures for the FSSAI legal placeholder tests."""

import json
from pathlib import Path

import pytest

LEGAL_DIR = Path(__file__).resolve().parent


@pytest.fixture
def load_fssai_config():
    """Load the FSSAI legal placeholder configuration."""

    def _load() -> dict:
        path = LEGAL_DIR / "fssai.json"
        assert path.exists(), f"missing FSSAI legal config: {path}"
        with path.open() as fh:
            return json.load(fh)["fssai"]

    return _load
