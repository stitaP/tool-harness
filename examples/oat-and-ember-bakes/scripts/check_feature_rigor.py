#!/usr/bin/env python3
"""US0159: No-feature-regression guardrails.

Cross-cutting guardrail check that fails the build when a feature area is
built without the minimum rigor standards defined in
docs/quality/standards.md.

Features checked:
- Marketing website / shop front (chatbot-triggered order capture included).
- CRM, sales pipeline and customer records (dashboards + chatbot workflows).
- Dashboards for each area.
- Workflows that the chatbot starts or triggers (order or refund captured in
  chat starts the matching CRM and ERP workflow).

Definition of done: `python scripts/check_feature_rigor.py` must exit 0.

Owner inputs still needed (TODO_OWNER, ask on ticket US0159; never invent):
- Approved quality bar checklist (values marked TODO_OWNER below).
- Chatbot workflow inventory (values marked TODO_OWNER below).

How to undo: disable or remove the checks in this script or in
docs/quality/standards.md.
"""

import os
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUALITY_STANDARDS = os.path.join(PACK_ROOT, "docs", "quality", "standards.md")
SOURCE_SPEC = os.path.join(
    PACK_ROOT, ".stitap", "design", "design-2026-11-18", "source.md"
)

# Feature areas the guardrail covers. Each must have minimum rigor standards
# in docs/quality/standards.md and must not be skipped.
FEATURE_AREAS = [
    "marketing_website",
    "shop_front",
    "crm_sales",
    "dashboards",
    "chatbot_workflows",
]

# Minimum standards each feature area must carry in docs/quality/standards.md.
REQUIRED_STANDARDS = {
    "marketing_website": ["detailed requirements"],
    "shop_front": ["detailed requirements"],
    "crm_sales": ["detailed requirements"],
    "dashboards": ["detailed requirements"],
    "chatbot_workflows": ["detailed requirements", "chatbot"],
}


def check_file(path: str) -> bool:
    return os.path.isfile(path) and os.path.getsize(path) > 0


def load_standards() -> str:
    if not check_file(QUALITY_STANDARDS):
        return ""
    with open(QUALITY_STANDARDS, "r", encoding="utf-8") as fh:
        return fh.read()


def load_source() -> str:
    if not check_file(SOURCE_SPEC):
        return ""
    with open(SOURCE_SPEC, "r", encoding="utf-8") as fh:
        return fh.read()


def collect_failures(standards: str, source: str) -> list:
    """Return the list of failed rigor checks for the given standards/source."""
    failures = []

    if not standards or not standards.strip():
        failures.append("docs/quality/standards.md is missing or empty")
        return failures

    lowered = standards.lower()

    for area, tokens in REQUIRED_STANDARDS.items():
        for token in tokens:
            if token not in lowered:
                failures.append(
                    f"docs/quality/standards.md is missing rigor standard "
                    f"'{token}' for feature area: {area}"
                )

    if source and ("must not go easy" not in source or "chatbot" not in source.lower()):
        failures.append(
            "source spec must state the no-feature-regression bar including chatbot workflows"
        )

    return failures


def main(argv: list) -> int:
    ok = True
    failures = []

    standards = load_standards()
    source = load_source()

    if not check_file(QUALITY_STANDARDS):
        failures.append("docs/quality/standards.md is missing or empty")
    else:
        failures.extend(collect_failures(standards, source))

    if not check_file(SOURCE_SPEC):
        failures.append(".stitap/design/design-2026-11-18/source.md is missing or empty")

    for failure in failures:
        print(f"FAIL: {failure}")
        ok = False

    if ok:
        print("FEATURE RIGOR CHECK OK")
        print("All feature areas covered by minimum quality standards.")
        return 0

    print("FEATURE RIGOR CHECK FAILED")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
