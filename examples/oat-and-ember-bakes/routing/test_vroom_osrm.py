"""US0183 — run by the card's check: `pytest routing -q`.

OSRM + VROOM route planning for Southern India roads, self-hosted (no Google Maps). Docker is not installed here, so the
services are not started: the tests check the verified images, that OSRM serves the prepared dataset, that VROOM asks
OSRM for road times, and that the setup script follows the OSRM steps, verifies the download and never downloads the
534 MB map without the owner's approval.
"""

import json
import os
import re
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda p: open(os.path.join(ROOT, p), encoding="utf-8").read()
COMPOSE = read("docker-compose.vroom-osrm.yml")
VROOM_CONF = read("config/vroom/config.yml")
CFG = json.loads(read("config/vroom/routing_config.json"))["routing"]
SETUP = os.path.join(ROOT, "scripts", "vroom-osrm-setup.sh")

OSRM_IMAGE = "ghcr.io/project-osrm/osrm-backend:v26.11.0-debian"
VROOM_IMAGE = "ghcr.io/vroom-project/vroom-docker:v1.15.0"
EXTRACT = "https://download.geofabrik.de/asia/india/southern-zone/southern-zone-latest.osm.pbf"


def run_setup(*args, env_extra=None):
    env = {k: v for k, v in os.environ.items() if k != "ALLOW_DOWNLOAD"}
    env.update(env_extra or {})
    return subprocess.run(["bash", SETUP, *args], cwd=ROOT, env=env, capture_output=True, text=True, timeout=30)


def test_services_use_the_verified_pinned_images():
    assert f"image: {OSRM_IMAGE}" in COMPOSE
    assert f"image: {VROOM_IMAGE}" in COMPOSE
    assert CFG["osrm"]["image"] == OSRM_IMAGE and CFG["vroom"]["image"] == VROOM_IMAGE
    assert ":latest" not in COMPOSE


def test_osrm_serves_the_prepared_southern_zone_dataset():
    assert '["osrm-routed", "--algorithm", "mld", "/data/southern-zone.osrm"]' in COMPOSE
    assert "./data/maps:/data" in COMPOSE
    assert CFG["osrm"]["dataset"] == "/data/southern-zone.osrm" and CFG["osrm"]["algorithm"] == "mld"


def test_vroom_asks_osrm_for_road_times():
    assert "VROOM_ROUTER=osrm" in COMPOSE and "./config/vroom:/conf" in COMPOSE
    assert re.search(r"routingServers:\s*\n\s*osrm:\s*\n\s*car:\s*\n\s*host: 'osrm'\s*\n\s*port: '5000'", VROOM_CONF)
    assert re.search(r"router: 'osrm'", VROOM_CONF) and re.search(r"port: 3000\b", VROOM_CONF)


def test_no_google_maps_anywhere():
    for text in (COMPOSE, VROOM_CONF, json.dumps(CFG), open(SETUP).read()):
        assert not re.search(r"googleapis|maps\.google|google_maps|gmaps|GOOGLE_.*KEY", text, re.I)


def test_setup_plan_follows_the_osrm_steps_and_downloads_nothing():
    r = run_setup("--plan")
    assert r.returncode == 0, r.stderr
    steps = r.stdout
    order = ["osrm-extract -p /opt/car.lua", "osrm-partition", "osrm-customize", "docker compose -f docker-compose.vroom-osrm.yml up -d"]
    pos = [steps.index(s) for s in order]
    assert pos == sorted(pos), steps
    assert EXTRACT in steps and f"{EXTRACT}.md5" in steps and "534 MB" in steps
    assert not os.path.exists(os.path.join(ROOT, "data", "maps", "southern-zone.osm.pbf"))


def test_setup_refuses_the_download_without_owner_approval():
    r = run_setup()
    assert r.returncode == 3
    assert "needs the owner's approval" in r.stderr and "ALLOW_DOWNLOAD=yes" in r.stderr


def test_setup_script_is_valid_bash_and_checks_the_checksum():
    assert subprocess.run(["bash", "-n", SETUP]).returncode == 0
    src = open(SETUP).read()
    assert "$EXTRACT_URL.md5" in src and "checksum mismatch" in src


def test_map_source_and_owner_inputs_are_recorded_not_invented():
    m = CFG["map_extract"]
    assert m["url"] == EXTRACT and m["md5_url"] == f"{EXTRACT}.md5" and m["size_mb"] == 534
    assert "ODbL" in m["licence"]
    assert CFG["vehicle_limits"] == {"battery_range_km": "TODO_OWNER", "load_capacity_kg": "TODO_OWNER"}
    assert "*.osm.pbf" in read("data/maps/.gitignore")
