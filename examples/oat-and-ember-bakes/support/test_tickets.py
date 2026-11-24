"""US01517 — run by the card's check: `pytest support -q`.

Support email and phone are the owner's (spec, owner data 2026-11-18: "hello@oatandember.in | +91 90000 12345"),
the ERPNext file and the TypeScript module agree, and a captured ticket keeps the customer's contact and lands in the
support queue. The TypeScript is run through node (Node runs .ts directly), not imported from Python.
"""

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # support/ sits in the project root
TICKETS = json.loads((ROOT / "erpnext/support/tickets.json").read_text(encoding="utf-8"))
EMAIL, PHONE = "hello@oatandember.in", "+91 90000 12345"


def ts(js: str):
    out = subprocess.run(["node", "--input-type=module", "-e", 'import * as s from "./src/lib/supportContact.ts";' + js],
                         cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_support_channels_are_the_owner_email_and_phone():
    ch = TICKETS["support_channels"]
    assert (ch["support_email"], ch["support_phone"]) == (EMAIL, PHONE)
    assert ch["support_email_status"] == ch["support_phone_status"] == "approved"
    assert ts("console.log(JSON.stringify([s.SUPPORT_EMAIL, s.SUPPORT_PHONE]))") == [EMAIL, PHONE]


def test_tickets_route_to_the_support_queue():
    assert [r["queue"] for r in TICKETS["support_channels"]["routing_rules"]] == ["support"]
    assert isinstance(TICKETS["tickets"], list)


def test_a_captured_ticket_links_to_the_customer_contact():
    r = ts('const r = s.captureSupportTicket({ customer_email: " customer@example.com ", customer_phone: "+91 98765 43210",'
           ' channel: "phone" }, new Date("2026-11-22T10:00:00Z"));'
           'console.log(JSON.stringify({ r, queue: s.supportQueueFor(r.ticket) }))')
    assert r["r"]["ok"] is True and r["r"]["errors"] == []
    assert r["r"]["ticket"]["customer"] == {"email": "customer@example.com", "phone": "+91 98765 43210"}
    assert r["r"]["ticket"]["channel"] == "phone"
    assert r["r"]["ticket"]["created_at"] == "2026-11-22T10:00:00.000Z"
    assert r["queue"] == "support"


def test_bad_contacts_are_refused():
    r = ts('console.log(JSON.stringify([s.captureSupportTicket({ customer_email: "not-an-email" }),'
           ' s.captureSupportTicket({ customer_phone: "12" }), s.validateSupportContact({ email: "a@b.in", phone: "+91 98765 43210" })]))')
    assert r[0]["ok"] is False and r[0]["errors"] == ["invalid support email"]
    assert r[1]["ok"] is False and r[1]["errors"] == ["invalid support phone"]
    assert r[2] == []
