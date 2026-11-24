"""US01516 — run by the card's check: `pytest operations -q`.

The founders' story and production facts must match the owner's words exactly (spec, owner data 2026-11-18), the doc
stays a draft until the owner approves it, and the validator Flint wrote behaves as described.
"""

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC = (ROOT / "docs/operations/founder-story.md").read_text(encoding="utf-8")
OPS = (ROOT / "src/operations.ts").read_text(encoding="utf-8")

STORY = ("Launched in November 2026 by Meera and Kabir in Visakhapatnam with a single goal: pairing wholesome regional "
         "grains like ragi, jowar and foxtail millet with indulgent, bakery-style flavours (molten chocoflow centres, real fruit "
         "crushes and crunchy butterscotch), all crafted 100% eggless with zero artificial preservatives.")


def one_line(s: str) -> str:
    return " ".join(s.split())


def node(js: str) -> dict:
    out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_founder_story_matches_the_owner_words():
    assert STORY in one_line(DOC)
    assert STORY in one_line(OPS)


def test_production_quality_facts_are_present():
    doc = one_line(DOC)
    assert "Baked daily in temperature-controlled convection deck ovens" in doc
    assert "Every batch rests 12 hours before chocolate enrobing or core-filling" in doc
    assert "restingPeriodHours: 12" in OPS


def test_doc_is_a_draft_until_the_owner_approves():
    assert "DRAFT" in DOC and "TODO_OWNER" in DOC


def test_validator_accepts_the_owner_facts_and_rejects_bad_input():
    ok = node('import { validateFounderStory, founderStoryFacts } from "./src/lib/founderStory.ts";'
              'console.log(JSON.stringify({ ok: validateFounderStory({}), facts: founderStoryFacts(),'
              ' bad: validateFounderStory({ storySummary: "short", bakingMethod: "", restingPeriodHours: 0 }) }))')
    assert ok["ok"] == {"valid": True, "errors": []}
    assert ok["facts"]["restingPeriodHours"] == 12
    assert ok["bad"]["valid"] is False and len(ok["bad"]["errors"]) == 3
