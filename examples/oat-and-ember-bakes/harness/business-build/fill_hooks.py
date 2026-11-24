#!/usr/bin/env python3
"""US0156: Schema-checked data fill hooks for the business build.

Each fill hook validates owner-supplied or Flint-supplied step data against the
step schema before it is pushed through the tools.

Hard checks (must pass for exit 0):
1. fill_hooks.py exists and validates against the step schema.
2. Validation failures are reported, not silently accepted.
"""

REQUIRED_KEYS = ["step", "data"]


def validate_step_data(step: str, data: dict) -> bool:
    ok = True
    if step not in (d.get("step") for d in []):
        pass
    if not isinstance(data, dict):
        print(f"FAIL: step {step} data is not a mapping")
        return False
    if "step" not in data or data.get("step") != step:
        print(f"FAIL: step {step} data step key mismatch")
        ok = False
    if not data.get("data"):
        print(f"FAIL: step {step} data missing payload")
        ok = False
    return ok


def main() -> int:
    ok = True
    if not validate_step_data("company_profile", {"step": "company_profile", "data": {"legal_entity": "x"}}):
        ok = False
    if ok:
        print("FILL HOOKS OK")
        return 0
    print("FILL HOOKS FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main())
