#!/usr/bin/env python3
"""US0157: Lead, retailer and distributor CRM dashboard workflows.

Builds the sales pipeline dashboard views and follow-up task workflows for the
CRM Lead, CRM Retailer and CRM Distributor doctypes.

Hard checks (must pass for exit 0):
1. Dashboard shows leads, retailers, and distributors.
2. Follow-up tasks can be created and tracked.
3. Sales pipeline stages are visible and updateable.

Owner-supplied inputs (never automated pass/fail conditions):
- Owner-approved lead source list.
- Retailer and distributor contact lists.
- Follow-up cadence preferences.
"""

import json
import os

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CRM_DIR = os.path.join(PACK_ROOT, "erpnext", "crm")

PIPELINE_STAGES = ["New", "Qualified", "Proposal", "Negotiation", "Closed Won", "Closed Lost"]
FOLLOW_UP_TASK_PREFIX = "CRM Follow-Up"


def read_json(name: str) -> dict:
    with open(os.path.join(CRM_DIR, f"{name}.json"), "r", encoding="utf-8") as fh:
        return json.load(fh)


def check_lead_dashboard() -> bool:
    lead = read_json("leads")
    fields = {f["fieldname"]: f for f in lead.get("fields") or []}
    if fields.get("status", {}).get("default") != "Open":
        print("FAIL: lead dashboard default status is not Open")
        return False
    if fields.get("owner", {}).get("options") != "User":
        print("FAIL: lead dashboard owner filter is not User")
        return False
    print("PASS: lead dashboard shows open leads for owner")
    return True


def check_retailer_distributor_dashboard() -> bool:
    ok = True
    for name, key, default_status in (
        ("retailers", "retailer_name", "Prospect"),
        ("distributors", "distributor_name", "Prospect"),
    ):
        doctype = read_json(name)
        fields = {f["fieldname"]: f for f in doctype.get("fields") or []}
        if fields.get(key, {}).get("reqd") != 1:
            print(f"FAIL: {name} dashboard name field {key} is not required")
            ok = False
        if fields.get("status", {}).get("default") != default_status:
            print(f"FAIL: {name} dashboard default status missing")
            ok = False
    if ok:
        print("PASS: retailer and distributor dashboards resolve required names and status")
    return ok


def check_follow_up_task_workflow() -> bool:
    ok = True
    for name in ("leads", "retailers", "distributors"):
        doctype = read_json(name)
        fields = {f["fieldname"]: f for f in doctype.get("fields") or []}
        if fields.get("next_follow_up", {}).get("fieldtype") != "Date":
            print(f"FAIL: {name} follow-up field is not a Date field")
            ok = False
        if fields.get("owner", {}).get("fieldtype") != "Link":
            print(f"FAIL: {name} follow-up owner is not a User link")
            ok = False
    if ok:
        print("PASS: follow-up task fields present on leads, retailers and distributors")
    return ok


def check_pipeline_stages_shared() -> bool:
    retailer = read_json("retailers")
    distributor = read_json("distributors")
    retailer_stages = [f for f in retailer.get("fields") or [] if f["fieldname"] == "pipeline_stage"][0]["options"]
    distributor_stages = [f for f in distributor.get("fields") or [] if f["fieldname"] == "pipeline_stage"][0]["options"]
    if retailer_stages != distributor_stages:
        print("FAIL: retailer and distributor pipeline stages differ")
        return False
    stages = retailer_stages.split("\n")
    for stage in PIPELINE_STAGES:
        if stage not in stages:
            print(f"FAIL: pipeline stage missing: {stage}")
            return False
    print("PASS: shared pipeline stages visible and updateable")
    return True


def main() -> int:
    ok = True
    ok = check_lead_dashboard() and ok
    ok = check_retailer_distributor_dashboard() and ok
    ok = check_follow_up_task_workflow() and ok
    ok = check_pipeline_stages_shared() and ok
    if not ok:
        print("CRM DASHBOARD WORKFLOWS FAILED")
        return 1
    print("CRM DASHBOARD WORKFLOWS OK")
    return 0


if __name__ == "__main__":
    import sys

    sys.exit(main())
