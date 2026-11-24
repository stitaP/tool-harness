"""Tests for the CRM Lead model and lead dashboard workflow."""

import json
from pathlib import Path

import pytest

CRM_DIR = Path(__file__).resolve().parent.parent.parent / "erpnext" / "crm"


def _load_doctype(name: str) -> dict:
    path = CRM_DIR / f"{name}.json"
    assert path.exists(), f"missing CRM doctype file: {path}"
    with path.open() as fh:
        return json.load(fh)


def test_crm_lead_doctype_file_exists() -> None:
    doctype = _load_doctype("leads")
    assert doctype["doctype"] == "CRM Lead"
    assert doctype["module"] == "Oat & Ember Bakes"


def test_crm_lead_has_required_name_field() -> None:
    doctype = _load_doctype("leads")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert "lead_name" in fields
    assert fields["lead_name"]["fieldtype"] == "Data"
    assert fields["lead_name"].get("reqd") == 1


def test_crm_lead_tracks_source_status_pipeline_and_follow_up() -> None:
    doctype = _load_doctype("leads")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert fields["source"]["fieldtype"] == "Select"
    assert "Website" in fields["source"]["options"]
    assert "Referral" in fields["source"]["options"]
    assert "Farmers Market" in fields["source"]["options"]
    assert "Retail Partner" in fields["source"]["options"]
    assert "Distributor" in fields["source"]["options"]
    assert "Other" in fields["source"]["options"]
    assert fields["status"]["fieldtype"] == "Select"
    assert fields["pipeline_stage"]["fieldtype"] == "Select"
    assert fields["next_follow_up"]["fieldtype"] == "Date"
    assert fields["owner"]["fieldtype"] == "Link"


def test_lead_dashboard_shows_open_leads_for_owner() -> None:
    doctype = _load_doctype("leads")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    # The lead dashboard filters on status and owner so the sales lead sees
    # only the leads assigned to them.
    assert fields["status"]["default"] == "Open"
    assert fields["owner"]["options"] == "User"
