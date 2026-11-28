#!/usr/bin/env python3
"""US0155: Bridge services config harness pack readiness check.

Hard checks (must pass for exit 0):
1. Bridge pack files exist: packs/bridges/config.yaml, packs/bridges/README.md.
2. Single YAML configuration file exists with all four bridge services:
   order to sales order, purchase order to pickup job, delivery trip to route,
   vehicle position to delivery status.
3. Each bridge service has source and target endpoints configured.
4. Missing ERPNext or Medusa endpoint is a failure with a clear error.

Definition of done: `python3 harness/tools/bridges/check_config.py` exits 0.

Exit codes: 0 = all hard checks passed, 1 = any hard check failed.
"""

import os
import sys

import yaml

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PACK_DIR = os.path.join(PROJECT_ROOT, "packs", "bridges")
CONFIG_PATH = os.path.join(PACK_DIR, "config.yaml")
README_PATH = os.path.join(PACK_DIR, "README.md")

BRIDGES = [
    "order_to_sales_order",
    "purchase_order_to_pickup_job",
    "delivery_trip_to_route",
    "vehicle_position_to_delivery_status",
]


def check_files_exist() -> bool:
    ok = True
    for p in (CONFIG_PATH, README_PATH):
        if not os.path.isfile(p):
            print(f"Missing file check FAILED: {p}")
            ok = False
    return ok


def check_config_loads() -> bool:
    try:
        with open(CONFIG_PATH, "r") as f:
            config = yaml.safe_load(f)
    except Exception as e:
        print(f"Bridge config check FAILED: could not parse {CONFIG_PATH}: {e}")
        return False
    if not isinstance(config, dict) or "bridge_services" not in config:
        print("Bridge config check FAILED: no bridge_services key in config.yaml")
        return False
    return True


def check_four_bridges() -> bool:
    try:
        with open(CONFIG_PATH, "r") as f:
            config = yaml.safe_load(f)
    except Exception:
        return False
    services = config.get("bridge_services") or []
    names = [s.get("name") for s in services if isinstance(s, dict)]
    ok = True
    for bridge in BRIDGES:
        if bridge not in names:
            print(f"Bridge check FAILED: missing bridge service {bridge}")
            ok = False
    if len(services) != 4:
        print(f"Bridge check FAILED: expected 4 bridge services, found {len(services)}")
        ok = False
    if ok:
        print(f"Bridge check PASSED: all four bridge services present: {', '.join(BRIDGES)}")
    return ok


def check_endpoints_configured() -> bool:
    try:
        with open(CONFIG_PATH, "r") as f:
            config = yaml.safe_load(f)
    except Exception:
        return False
    services = config.get("bridge_services") or []
    ok = True
    for s in services:
        if not isinstance(s, dict):
            ok = False
            continue
        endpoints = s.get("endpoints") or {}
        if not endpoints.get("source_url") or not endpoints.get("target_url"):
            print(f"Bridge check FAILED: {s.get('name')} missing source_url or target_url")
            ok = False
    if ok:
        print("Bridge check PASSED: all bridge services have source and target endpoints configured")
    return ok


def check_required_endpoints_present() -> bool:
    """Missing ERPNext or Medusa endpoint must fail with a clear error."""
    try:
        with open(CONFIG_PATH, "r") as f:
            config = yaml.safe_load(f)
    except Exception as e:
        print(f"Bridge config check FAILED: could not read {CONFIG_PATH}: {e}")
        return False
    services = config.get("bridge_services") or []
    ok = True
    for s in services:
        if not isinstance(s, dict):
            ok = False
            continue
        source = s.get("source") or ""
        target = s.get("target") or ""
        if source == "shop" and not (s.get("endpoints") or {}).get("source_url"):
            print("Bridge config check FAILED: missing Medusa (shop) endpoint URL for order_to_sales_order")
            ok = False
        if source == "erpnext" and not (s.get("endpoints") or {}).get("source_url"):
            print("Bridge config check FAILED: missing ERPNext endpoint URL")
            ok = False
        if target == "erpnext" and not (s.get("endpoints") or {}).get("target_url"):
            print("Bridge config check FAILED: missing ERPNext endpoint URL for target")
            ok = False
    if ok:
        print("Bridge config check PASSED: required ERPNext and Medusa endpoints are configured")
    return ok


def main() -> int:
    ok = True
    ok = check_files_exist() and ok
    ok = check_config_loads() and ok
    ok = check_four_bridges() and ok
    ok = check_endpoints_configured() and ok
    ok = check_required_endpoints_present() and ok
    if not ok:
        print("Bridge config check FAILED")
        return 1
    print("Bridge config check PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
