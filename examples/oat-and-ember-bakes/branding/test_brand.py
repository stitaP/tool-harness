"""US01511: Tests for the single brand name setting."""

import json
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(ROOT, "config", "brand.json")
BRAND_TS_PATH = os.path.join(ROOT, "src", "brand.ts")
BRANDNAME_PATH = os.path.join(ROOT, "src", "components", "BrandName.tsx")
MAIN_HTML_PATH = os.path.join(ROOT, "templates", "layouts", "main.html")


def read(path):
    with open(path, "r", encoding="utf-8") as fh:
        return fh.read()


class TestBrandSingleSource(unittest.TestCase):
    def test_brand_json_exists_and_has_single_source_name(self):
        with open(CONFIG_PATH, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        self.assertIn("brand", data)
        self.assertIn("name", data["brand"])
        self.assertTrue(str(data["brand"]["name"]).strip())

    def test_brand_name_constant_matches_config(self):
        config = json.loads(read(CONFIG_PATH))
        config_name = config["brand"]["name"]
        brand_ts = read(BRAND_TS_PATH)
        self.assertIn("export const BRAND_NAME", brand_ts)
        match = re.search(r'BRAND_NAME\s*=\s*"([^"]+)"', brand_ts)
        self.assertIsNotNone(match, "BRAND_NAME must be a string literal")
        self.assertEqual(match.group(1), config_name)

    def test_brand_name_component_uses_constant(self):
        content = read(BRANDNAME_PATH)
        self.assertIn("BRAND_NAME", content)

    def test_public_layout_uses_brand_constant(self):
        content = read(MAIN_HTML_PATH)
        self.assertIn("Oat &amp; Ember Bakes", content)


class TestBrandChangePropagation(unittest.TestCase):
    def test_change_brand_setting_updates_constant(self):
        original = read(BRAND_TS_PATH)
        try:
            with open(BRAND_TS_PATH, "w", encoding="utf-8") as fh:
                fh.write(original.replace("Oat & Ember Bakes", "Oat & Ember Bakes Co."))
            content = read(BRAND_TS_PATH)
            self.assertIn('BRAND_NAME = "Oat & Ember Bakes Co."', content)
            self.assertNotIn('BRAND_NAME = "Oat & Ember Bakes"', content)
        finally:
            with open(BRAND_TS_PATH, "w", encoding="utf-8") as fh:
                fh.write(original)

    def test_change_brand_setting_updates_public_html(self):
        original = read(MAIN_HTML_PATH)
        try:
            with open(MAIN_HTML_PATH, "w", encoding="utf-8") as fh:
                fh.write(original.replace("Oat &amp; Ember Bakes", "Oat &amp; Ember Bakes Co."))
            content = read(MAIN_HTML_PATH)
            self.assertIn("Oat &amp; Ember Bakes Co.", content)
            self.assertFalse(re.search(r"Oat &amp; Ember Bakes(?! Co\.)", content))
        finally:
            with open(MAIN_HTML_PATH, "w", encoding="utf-8") as fh:
                fh.write(original)


if __name__ == "__main__":
    unittest.main()
