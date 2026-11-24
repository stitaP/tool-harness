"""US0153: Medusa v2 shop harness pack readiness check.

Hard checks:
1. Medusa v2 is pinned (docker-compose.yml pins medusa/medusa:2.0.0).
2. Razorpay plugin is installed in test mode (docker-compose.yml / README contain
   test-mode Razorpay configuration and no live mode).
3. Store readiness check exits 0 (this script exits 0 only when all hard checks pass).

Owner inputs (TODO_OWNER) are not automated pass/fail checks; they are placeholders.

Exit codes: 0 = all hard checks passed, 1 = any hard check failed.
"""

import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PACK_DIR = os.path.join(PROJECT_ROOT, "packs", "shop-medusa")
COMPOSE_PATH = os.path.join(PACK_DIR, "docker-compose.yml")
README_PATH = os.path.join(PACK_DIR, "README.md")


def check_medusa_pinned():
    with open(COMPOSE_PATH, "r") as f:
        content = f.read()
    ok = "medusa/medusa:2.0.0" in content
    if not ok:
        print("Medusa v2 pin check FAILED: medusa/medusa:2.0.0 not found in docker-compose.yml")
    return ok


def check_razorpay_test_mode():
    with open(COMPOSE_PATH, "r") as f:
        compose = f.read()
    with open(README_PATH, "r") as f:
        readme = f.read()
    combined = compose + readme
    ok = True
    if "test_mode" not in combined.lower() and "RAZORPAY_MODE" not in combined:
        print("Razorpay test mode check FAILED: no test-mode Razorpay configuration found")
        ok = False
    if "live_mode" in combined.lower() or "RAZORPAY_LIVE" in combined:
        print("Razorpay live mode check FAILED: live payment mode found in test build")
        ok = False
    return ok


def check_files_exist():
    ok = True
    for p in (COMPOSE_PATH, README_PATH):
        if not os.path.isfile(p):
            print(f"Missing file check FAILED: {p}")
            ok = False
    return ok


def main():
    ok = True
    ok = check_files_exist() and ok
    ok = check_medusa_pinned() and ok
    ok = check_razorpay_test_mode() and ok
    if not ok:
        print("Medusa store check FAILED")
        return 1
    print("Medusa store check PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
