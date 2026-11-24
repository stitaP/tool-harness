"""US0159: Tests for the no-feature-regression guardrails check."""

import os
import sys
import unittest

SCRIPT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, SCRIPT_DIR)

from scripts.check_feature_rigor import (  # noqa: E402
    FEATURE_AREAS,
    REQUIRED_STANDARDS,
    collect_failures,
)


FULL_STANDARDS = (
    "# Quality Standards\n\n"
    "## No-feature-regression bar\n\n"
    "The build must not go easy on any feature.\n\n"
    "## Minimum standards per feature type\n\n"
    "### Marketing website\n\n"
    "- Every section needs detailed requirements: copy, sources, and creative direction.\n\n"
    "### Shop front\n\n"
    "- Detailed requirements for products, flavours, prices in INR, and shipping options.\n\n"
    "### CRM and sales pipeline\n\n"
    "- Detailed requirements for leads, retailers, distributors, follow-ups and the sales pipeline.\n\n"
    "### Dashboards\n\n"
    "- Detailed requirements for each area dashboard.\n\n"
    "### Chatbot-triggered workflows\n\n"
    "- Detailed requirements for workflows that the chatbot starts or triggers.\n"
)


class TestFeatureRigorCheck(unittest.TestCase):
    def test_all_feature_areas_are_covered(self):
        self.assertEqual(
            sorted(FEATURE_AREAS),
            sorted(
                [
                    "marketing_website",
                    "shop_front",
                    "crm_sales",
                    "dashboards",
                    "chatbot_workflows",
                ]
            ),
        )

    def test_required_standards_cover_all_feature_areas(self):
        self.assertEqual(
            sorted(REQUIRED_STANDARDS.keys()),
            sorted(FEATURE_AREAS),
        )

    def test_no_missing_required_standards_defined(self):
        for area, tokens in REQUIRED_STANDARDS.items():
            self.assertTrue(
                tokens,
                f"Feature area {area} must have at least one required standard token",
            )

    def test_full_standards_pass(self):
        self.assertEqual(
            collect_failures(FULL_STANDARDS, "The build must not go easy on any feature."),
            [],
        )

    def test_missing_detailed_requirements_fails(self):
        standards = (
            "# Quality Standards\n\n"
            "## No-feature-regression bar\n\n"
            "The build must not go easy on any feature.\n\n"
            "## Minimum standards per feature type\n\n"
            "### Marketing website\n\n"
            "- Creative direction only, no detailed requirements.\n"
        )
        failures = collect_failures(standards, "The build must not go easy on any feature.")
        self.assertTrue(
            any("missing rigor standard 'detailed requirements'" in f for f in failures),
            f"Expected missing detailed requirements failure, got: {failures}",
        )

    def test_missing_chatbot_token_fails(self):
        standards = (
            "# Quality Standards\n\n"
            "## No-feature-regression bar\n\n"
            "The build must not go easy on any feature.\n\n"
            "## Minimum standards per feature type\n\n"
            "### Marketing website\n\n"
            "- Every section needs detailed requirements: copy, sources, and creative direction.\n\n"
            "### Shop front\n\n"
            "- Detailed requirements for products, flavours, prices in INR, and shipping options.\n\n"
            "### CRM and sales pipeline\n\n"
            "- Detailed requirements for leads, retailers, distributors, follow-ups and the sales pipeline.\n\n"
            "### Dashboards\n\n"
            "- Detailed requirements for each area dashboard.\n\n"
            "### Chatbot-triggered workflows\n\n"
            "- Detailed requirements for workflows that the chatbot starts or triggers.\n"
        )
        failures = collect_failures(standards, "The build must not go easy on any feature.")
        self.assertIn(
            "docs/quality/standards.md is missing rigor standard 'chatbot' for feature area: chatbot_workflows",
            failures,
        )

    def test_source_without_chatbot_bar_fails(self):
        standards = FULL_STANDARDS
        source = "The build must not go easy on any feature."
        failures = collect_failures(standards, source)
        self.assertIn(
            "source spec must state the no-feature-regression bar including chatbot workflows",
            failures,
        )


if __name__ == "__main__":
    unittest.main()
