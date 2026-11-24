"""Tests for the CRM Retailer and Distributor models and pipeline workflows."""

import json
from pathlib import Path

import pytest

CRM_DIR = Path(__file__).resolve().parent.parent.parent / "erpnext" / "crm"


def _load_doctype(name: str) -> dict:
    path = CRM_DIR / f"{name}.json"
    assert path.exists(), f"missing CRM doctype file: {path}"
    with path.open() as fh:
        return json.load(fh)


def test_crm_retailer_doctype_file_exists() -> None:
    doctype = _load_doctype("retailers")
    assert doctype["doctype"] == "CRM Retailer"
    assert doctype["module"] == "Oat & Ember Bakes"


def test_crm_retailer_has_required_name_and_contact_fields() -> None:
    doctype = _load_doctype("retailers")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert fields["retailer_name"]["fieldtype"] == "Data"
    assert fields["retailer_name"].get("reqd") == 1
    assert fields["contact_name"]["fieldtype"] == "Data"
    assert fields["email"]["fieldtype"] == "Data"
    assert fields["phone"]["fieldtype"] == "Data"
    assert fields["location"]["fieldtype"] == "Data"


def test_crm_retailer_tracks_status_pipeline_and_follow_up() -> None:
    doctype = _load_doctype("retailers")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert fields["status"]["fieldtype"] == "Select"
    assert fields["pipeline_stage"]["fieldtype"] == "Select"
    assert fields["next_follow_up"]["fieldtype"] == "Date"
    assert fields["owner"]["fieldtype"] == "Link"


def test_crm_distributor_doctype_file_exists() -> None:
    doctype = _load_doctype("distributors")
    assert doctype["doctype"] == "CRM Distributor"
    assert doctype["module"] == "Oat & Ember Bakes"


def test_crm_distributor_has_required_name_and_territory_fields() -> None:
    doctype = _load_doctype("distributors")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert fields["distributor_name"]["fieldtype"] == "Data"
    assert fields["distributor_name"].get("reqd") == 1
    assert fields["territory"]["fieldtype"] == "Data"
    assert fields["email"]["fieldtype"] == "Data"
    assert fields["phone"]["fieldtype"] == "Data"


def test_crm_distributor_tracks_status_pipeline_and_follow_up() -> None:
    doctype = _load_doctype("distributors")
    fields = {f["fieldname"]: f for f in doctype["fields"]}
    assert fields["status"]["fieldtype"] == "Select"
    assert fields["pipeline_stage"]["fieldtype"] == "Select"
    assert fields["next_follow_up"]["fieldtype"] == "Date"
    assert fields["owner"]["fieldtype"] == "Link"


def test_retailer_and_distributor_pipeline_stages_are_shared() -> None:
    retailer = _load_doctype("retailers")
    distributor = _load_doctype("distributors")
    retailer_stages = [f for f in retailer["fields"] if f["fieldname"] == "pipeline_stage"][0][
        "options"
    ]
    distributor_stages = [f for f in distributor["fields"] if f["fieldname"] == "pipeline_stage"][0][
        "options"
    ]
    assert retailer_stages == distributor_stages
    for stage in ["New", "Qualified", "Proposal", "Negotiation", "Closed Won", "Closed Lost"]:
        assert stage in retailer_stages.split("\n")
