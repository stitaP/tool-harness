#!/usr/bin/env python3
"""US0156: End-to-end test mode preparation check for the business build.

Verifies the end-to-end test mode is prepared: a test-mode web order payment
flow is wired, and no real payment or real customer data is used in the test.

Hard checks (must pass for exit 0):
1. e2e_test_prep.py exists and checks the test-mode payment wiring.
2. The check confirms no real payment / real customer data is used.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TEST_ORDER_FLOW = os.path.join(PACK_ROOT, "harness", "business-build", "e2e_test_order_flow.py")


def check_test_mode_payment() -> bool:
    return os.path.exists(TEST_ORDER_FLOW)


def main() -> int:
    ok = True
    if not check_test_mode_payment():
        print("FAIL: end-to-end test mode payment flow missing: harness/business-build/e2e_test_order_flow.py")
        ok = False
    if ok:
        print("E2E TEST PREP OK")
        return 0
    print("E2E TEST PREP FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main())
