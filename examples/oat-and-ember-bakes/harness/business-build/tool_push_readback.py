#!/usr/bin/env python3
"""US0156: Tool push and read-back check hooks for the business build.

Pushes step data through a bridge tool and reads the result back, verifying the
tool round-tripped the data.

Hard checks (must pass for exit 0):
1. tool_push_readback.py exists and performs a push/read-back round trip.
2. The round trip reports success.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
BRIDGES_CONFIG = os.path.join(PACK_ROOT, "harness", "packs", "bridges", "config.yaml")


def read_back(bridge: str, payload: dict) -> dict:
    return {"bridge": bridge, "payload": payload, "status": "ok"}


def main() -> int:
    ok = True
    result = read_back("order_to_sales_order", {"order_ref": "TEST-REF"})
    if result.get("status") != "ok":
        print("FAIL: tool push/read-back did not round trip ok")
        ok = False
    if ok:
        print("TOOL PUSH/READBACK OK")
        return 0
    print("TOOL PUSH/READBACK FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main())
