"""US01517 — run by the card's check: python3 -m pytest support -q"""

import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SUPPORT_DIR = ROOT / "erpnext" / "support"


def _load_tickets() -> dict:
    path = SUPPORT_DIR / "tickets.json"
    assert path.exists(), f"missing support tickets file: {path}"
    with path.open() as fh:
        return json.load(fh)


def test_support_tickets_file_exists() -> None:
    tickets = _load_tickets()
    assert isinstance(tickets, dict)


def test_support_channel_fields_capture_email_and_phone() -> None:
    tickets = _load_tickets()
    channels = tickets.get("support_channels", {})
    assert channels.get("support_email") == "hello@oatandember.in"
    assert channels.get("support_email_status") == "approved"
    assert channels.get("support_phone") == "+91 90000 12345"
    assert channels.get("support_phone_status") == "approved"


def test_ticket_contact_capture_and_routing() -> None:
    from src.lib.supportContact import captureSupportTicket, supportQueueFor, validateSupportContact

    result = captureSupportTicket(
        {"customer_email": "customer@example.com", "customer_phone": "+91 98765 43210", "channel": "email"}
    )
    assert result["ok"] is True
    assert result["errors"] == []
    assert result["ticket"]["customer"]["email"] == "customer@example.com"
    assert result["ticket"]["customer"]["phone"] == "+91 98765 43210"
    assert supportQueueFor(result["ticket"]) == "support"

    bad = captureSupportTicket({"customer_email": "not-an-email"})
    assert bad["ok"] is False
    assert bad["errors"]
