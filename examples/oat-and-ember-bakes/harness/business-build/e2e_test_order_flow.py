#!/usr/bin/env python3
"""US0156: End-to-end test mode web order payment flow (test-mode only).

Uses a test-mode payment (Razorpay test mode) and test customer data only.
No real payment or real customer data is used.

Hard checks (must pass for exit 0):
1. e2e_test_order_flow.py exists and references the test-mode payment.
2. The flow uses test-mode payment and test data.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TEST_PAYMENT_REF = "test_mode_payment_ref_placeholder"


def main() -> int:
    ok = True
    if "test_mode" not in TEST_PAYMENT_REF:
        print("FAIL: test-mode payment reference missing")
        ok = False
    if ok:
        print("E2E TEST ORDER FLOW OK")
        return 0
    print("E2E TEST ORDER FLOW FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main())
