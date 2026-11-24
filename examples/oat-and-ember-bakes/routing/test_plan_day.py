"""US0184 — run by the card's check: `pytest routing/test_plan_day.py -q`.

One route per EV combining raw-material pickups and cookie deliveries, within battery range (VROOM max_distance) and
load (capacity). VROOM is not running here (no Docker), so the script plans offline with the same constraints; a plan
is only a proposal and is never dispatched.
"""

import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAY = json.load(open(os.path.join(ROOT, "data", "routes", "daily_routes.json")))
SCRIPT = os.path.join(ROOT, "scripts", "vroom-plan-day.sh")


def plan(day):
    js = ('import { planDayOffline } from "./src/modules/dayPlan.ts";'
          'console.log(JSON.stringify(planDayOffline(JSON.parse(process.argv[1]))))')
    out = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(day)], cwd=ROOT, capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def day_with(max_distance=120000, capacity=600, jobs=None):
    d = json.loads(json.dumps(DAY))
    d["vehicles"][0].update(max_distance=max_distance, capacity=[capacity])
    if jobs is not None:
        d["jobs"] = jobs
    return d


def test_day_file_is_vroom_input_with_sample_values_marked():
    v = DAY["vehicles"][0]
    assert v["start"] == v["end"] == [83.205, 17.684]          # the kitchen at Sample Nagar (approx.), as in evFleet.ts
    assert v["capacity"][0] > 0 and v["max_distance"] > 0
    kinds = sorted("delivery" if "delivery" in j else "pickup" for j in DAY["jobs"])
    assert kinds == ["delivery", "pickup"]
    assert "TODO_OWNER" in DAY["_note"] and "SAMPLE" in DAY["_note"]


def test_one_ev_with_enough_range_gets_one_route_with_the_pickup_and_the_delivery():
    p = plan(DAY)
    assert p["code"] == 0 and p["dispatched"] is False
    assert p["summary"] == {"routes": 1, "unassigned": 0, "distance": p["routes"][0]["distance"]}
    steps = p["routes"][0]["steps"]
    assert [s["type"] for s in steps] == ["start", "job", "job", "end"]
    assert sorted(s["id"] for s in steps if s["type"] == "job") == [1, 2]
    assert p["routes"][0]["distance"] <= DAY["vehicles"][0]["max_distance"]


def test_battery_range_below_the_route_leaves_the_far_job_unassigned_with_the_reason():
    p = plan(day_with(max_distance=50000))
    assert [u["id"] for u in p["unassigned"]] == [2]           # the Anakapalle pickup is beyond 50 km round trip
    assert "cannot reach" in p["unassigned"][0]["reason"]
    assert all(r["distance"] <= 50000 for r in p["routes"])


def test_load_limit_is_respected():
    heavy = [{"id": 1, "location": [83.2185, 17.6868], "pickup": [500]}, {"id": 2, "location": [83.22, 17.69], "pickup": [200]}]
    p = plan(day_with(capacity=600, jobs=heavy))
    assert [u["id"] for u in p["unassigned"]] == [2]
    assert "payload" in p["unassigned"][0]["reason"]


def test_a_bad_day_file_is_refused():
    bad = day_with()
    bad["jobs"][0].pop("delivery")
    js = ('import { validateDay } from "./src/modules/dayPlan.ts";'
          'console.log(JSON.stringify(validateDay(JSON.parse(process.argv[1]))))')
    out = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(bad)], cwd=ROOT, capture_output=True, text=True)
    assert json.loads(out.stdout) == ["job 1: give either a delivery or a pickup amount"]


def test_script_plans_for_review_and_dispatches_nothing(tmp_path):
    out = tmp_path / "plan.json"
    env = {**os.environ, "VROOM_URL": "http://127.0.0.1:9"}     # nothing listens: the offline path
    r = subprocess.run(["bash", SCRIPT, "data/routes/daily_routes.json", str(out)], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "nothing was dispatched" in r.stdout and "planned offline" in r.stdout
    p = json.loads(out.read_text())
    assert p["dispatched"] is False and p["summary"]["routes"] == 1


def test_shared_routing_config_points_to_the_day_plan():
    cfg = json.load(open(os.path.join(ROOT, "config", "vroom", "routing_config.json")))["routing"]
    assert cfg["plan_day"]["input"] == "data/routes/daily_routes.json"
    assert cfg["plan_day"]["dispatch"].startswith("manual")
    assert cfg["vehicle_limits"] == {"battery_range_km": "TODO_OWNER", "load_capacity_kg": "TODO_OWNER"}
