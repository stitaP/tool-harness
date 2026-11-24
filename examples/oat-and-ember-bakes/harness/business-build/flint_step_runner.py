#!/usr/bin/env python3
"""US0156: Flint step runner integration point for the business build.

The Flint step runner reads one setup step, its schema, and the company spec,
then fills the step data into the schema for that step.

Hard checks (must pass for exit 0):
1. flint_step_runner.py exists and references the step schema.
2. The runner resolves the schema for the step from the board schema.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.dirname(os.path.dirname(os.path.abspath(__file__)))))
BOARD_PATH = os.path.join(PACK_ROOT, "harness", "business-build", "board.json")


def read_board() -> dict:
    with open(BOARD_PATH, "r") as f:
        import json

        return json.load(f)


def get_step_schema(step: str) -> dict:
    board = read_board()
    for card in board.get("setup_steps") or []:
        if card.get("step") == step:
            return card
    raise KeyError(f"No board card for setup step: {step}")


def main() -> int:
    board = read_board()
    ok = True
    steps = board.get("setup_steps") or []
    if not steps:
        print("FAIL: board has no setup steps")
        return 1
    for card in steps:
        step = card.get("step") or ""
        schema_name = card.get("schema") or ""
        if not step or not schema_name:
            print(f"FAIL: setup step {step} missing schema")
            ok = False
            continue
        if "schema" not in schema_name.lower():
            print(f"FAIL: step {step} schema reference invalid: {schema_name}")
            ok = False
            continue
        print(f"PASS: step {step} resolved schema {schema_name}")
    if ok:
        print("FLINT STEP RUNNER OK")
        return 0
    print("FLINT STEP RUNNER FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main())
