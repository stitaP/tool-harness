"""Shared pytest fixtures for the customer support channel capture tests."""

import json
from pathlib import Path

import pytest

SUPPORT_DIR = Path(__file__).resolve().parent


@pytest.fixture
def load_support_config():
    """Load the support tickets configuration."""

    def _load() -> dict:
        path = SUPPORT_DIR / "tickets.json"
        assert path.exists(), f"missing support tickets file: {path}"
        with path.open() as fh:
            return json.load(fh)

    return _load
