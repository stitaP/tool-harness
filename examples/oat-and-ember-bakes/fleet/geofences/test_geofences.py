"""US0185 — run by the card's check: `pytest fleet/geofences -q`.

Traccar geofences for the factory, vendor pickup and delivery points, and alert rules for geofence events, in Traccar's
real API shapes (openapi.yaml; CIRCLE WKT with latitude first). No location is invented: with TODO_OWNER locations
nothing is created. A fake Traccar server checks the requests, since Docker is not installed here.
"""

import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FENCES = json.load(open(os.path.join(ROOT, "config", "traccar.geofences.json")))["geofences"]
ALERTS = json.load(open(os.path.join(ROOT, "config", "traccar.alerts.json")))["alerts"]
SCRIPT = os.path.join(ROOT, "scripts", "traccar-geofence-setup.sh")
SAMPLE = {"Factory": (17.684, 83.205), "Vendor Pickup": (17.691, 83.004), "Delivery": (17.7231, 83.3013)}   # test values only


def node(js, *args):
    out = subprocess.run(["node", "--input-type=module", "-e", 'import * as g from "./src/modules/geofences.ts";' + js, "--", *map(json.dumps, args)],
                         cwd=ROOT, capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def supplied():
    return [{**f, "center": {"lat": SAMPLE[f["name"]][0], "lng": SAMPLE[f["name"]][1]}} for f in FENCES]


def test_no_owner_location_is_invented():
    assert [f["name"] for f in FENCES] == ["Factory", "Vendor Pickup", "Delivery"]
    assert all(str(f["center"]["lat"]).startswith("TODO_OWNER") and str(f["center"]["lng"]).startswith("TODO_OWNER") for f in FENCES)
    assert node("console.log(JSON.stringify(g.pendingInputs(JSON.parse(process.argv[1]))))", FENCES) == ["Factory", "Vendor Pickup", "Delivery"]


def test_without_locations_the_setup_creates_nothing():
    r = subprocess.run(["bash", SCRIPT, "--plan"], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert r.returncode == 3
    assert "pending owner input" in r.stderr and "nothing created" in r.stderr


def test_with_supplied_locations_three_geofences_are_created_in_traccar_wkt():
    reqs = node("console.log(JSON.stringify(g.createRequests(JSON.parse(process.argv[1]), JSON.parse(process.argv[2]))))", supplied(), ALERTS)
    fences = [r for r in reqs if r["path"] == "/api/geofences"]
    assert [r["body"]["name"] for r in fences] == ["Factory", "Vendor Pickup", "Delivery"]
    assert fences[0]["body"]["area"] == "CIRCLE (17.684 83.205, 150)"          # latitude first, radius in metres
    assert all(r["method"] == "POST" for r in reqs)


def test_alert_rules_are_geofence_enter_and_exit_with_no_unrequested_channels():
    assert [a["type"] for a in ALERTS] == ["geofenceEnter", "geofenceExit"]
    assert all(a["notificators"] == "web" for a in ALERTS)
    bad = [{"type": "geofenceEnter", "always": True, "notificators": "web,mail"}]
    assert node("console.log(JSON.stringify(g.checkAlerts(JSON.parse(process.argv[1]))))", bad) == ['geofenceEnter: notificator "web,mail" was not requested (owner input: channels)']


def test_apply_creates_and_links_everything_on_a_fake_traccar():
    js = """
      const calls = []; let id = 100;
      const fake = async (url, init) => { calls.push([init.method, url.replace('http://t:8082', ''), init.body ? JSON.parse(init.body) : null, init.headers.authorization]);
        return { ok: true, status: 200, json: async () => url.endsWith('/api/devices') ? [{ id: 1 }, { id: 2 }] : { id: ++id } }; };
      const r = await g.applyToTraccar(JSON.parse(process.argv[1]), JSON.parse(process.argv[2]), { url: 'http://t:8082', token: 'tok', fetch: fake });
      console.log(JSON.stringify({ r, calls }));"""
    out = node(js, supplied(), ALERTS)
    assert out["r"] == {"geofences": [101, 102, 103], "notifications": [104, 105], "links": 10}
    perms = [c[2] for c in out["calls"] if c[1] == "/api/permissions"]
    assert {"deviceId": 1, "geofenceId": 101} in perms and {"deviceId": 2, "notificationId": 105} in perms
    assert all(c[3] == "Bearer tok" for c in out["calls"])


def test_wkt_refuses_a_non_coordinate():
    js = "try { g.wktCircle('TODO_OWNER', 83.2, 100); console.log('null'); } catch (e) { console.log(JSON.stringify(e.message)); }"
    assert node(js) == "a circle needs a real latitude, longitude and radius"
