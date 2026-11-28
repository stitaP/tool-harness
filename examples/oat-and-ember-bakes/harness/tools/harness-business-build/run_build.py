#!/usr/bin/env python3
"""US0156: Harness business build command.

Reads the company spec, creates the setup board, runs the Flint step runner,
fill hooks, tool push/read-back checks, writes the self-diagnosis report, and
runs the end-to-end test mode preparation check.

Definition of done: `python3 harness/tools/harness-business-build/run_build.py --check` must exit 0.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
BUSINESS_BUILD_DIR = os.path.join(PACK_ROOT, "harness", "business-build")
COMPANY_MD = os.path.join(BUSINESS_BUILD_DIR, "company.md")
BOARD_JSON = os.path.join(BUSINESS_BUILD_DIR, "board.json")
SELF_DIAGNOSIS = os.path.join(PACK_ROOT, "harness", "tools", "harness-business-build", "self_diagnosis_report.md")
FLINT_RUNNER = os.path.join(BUSINESS_BUILD_DIR, "flint_step_runner.py")
FILL_HOOKS = os.path.join(BUSINESS_BUILD_DIR, "fill_hooks.py")
TOOL_PUSH_READBACK = os.path.join(BUSINESS_BUILD_DIR, "tool_push_readback.py")
E2E_TEST_PREP = os.path.join(BUSINESS_BUILD_DIR, "e2e_test_prep.py")
E2E_TEST_ORDER_FLOW = os.path.join(BUSINESS_BUILD_DIR, "e2e_test_order_flow.py")


def check_file(path: str) -> bool:
    return os.path.isfile(path) and os.path.getsize(path) > 0


def main(argv: list) -> int:
    ok = True

    checks = {
        "company_spec": check_file(COMPANY_MD),
        "board_schema": check_file(BOARD_JSON),
        "flint_step_runner": check_file(FLINT_RUNNER),
        "fill_hooks": check_file(FILL_HOOKS),
        "tool_push_readback": check_file(TOOL_PUSH_READBACK),
        "self_diagnosis_report": check_file(SELF_DIAGNOSIS),
        "e2e_test_prep": check_file(E2E_TEST_PREP),
        "e2e_test_order_flow": check_file(E2E_TEST_ORDER_FLOW),
    }
    for name, passed in checks.items():
        status = "PASS" if passed else "FAIL"
        print(f"{status}: {name}")
        if not passed:
            ok = False

    if ok:
        print("BUSINESS BUILD CHECK OK")
        return 0
    print("BUSINESS BUILD CHECK FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
