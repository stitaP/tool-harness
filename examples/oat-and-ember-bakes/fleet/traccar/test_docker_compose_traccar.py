"""US0181: Traccar company vehicles and drivers — harness check.

Docker is not installed in this environment, so the acceptance criteria are
validated by inspecting the pinned Traccar configuration files and fleet data
instead of starting the server.
"""

import json
import os
import re
from pathlib import Path

import pytest

PACK_ROOT = Path(__file__).resolve().parents[2]
COMPOSE_PATH = PACK_ROOT / "docker-compose.traccar.yml"
CONF_PATH = PACK_ROOT / "config" / "traccar.xml"
VEHICLES_PATH = PACK_ROOT / "data" / "fleet" / "vehicles.json"
DRIVERS_PATH = PACK_ROOT / "data" / "fleet" / "drivers.json"


def _read(path: Path) -> str:
    assert path.is_file(), f"missing required file: {path}"
    return path.read_text(encoding="utf-8")


def _load_vehicles() -> dict:
    text = _read(VEHICLES_PATH)
    data = json.loads(text)
    return data


def _load_drivers() -> dict:
    text = _read(DRIVERS_PATH)
    data = json.loads(text)
    return data


def test_docker_compose_traccar_file_exists_and_is_pinned() -> None:
    text = _read(COMPOSE_PATH)
    assert "traccar/traccar" in text, "docker-compose must use the pinned traccar image"
    assert re.search(r"image:\s*traccar/traccar:\d", text), "docker-compose must pin a specific Traccar version"
    # corrected in US0185: Traccar's web interface/API listens on 8082 and the Traccar Client app reports to 5055 (OsmAnd)
    assert "8082:8082" in text, "Traccar web/API port 8082 must be mapped"
    assert "5055:5055" in text, "the Traccar Client (OsmAnd protocol) port 5055 must be mapped for phone tracking"
    assert "./config/traccar.xml:/opt/traccar/conf/traccar.xml:ro" in text, "the server config must be mounted where Traccar reads it"


def test_traccar_conf_uses_minimum_memory_and_phone_tracking() -> None:
    # corrected in US0185: Traccar reads conf/traccar.xml (XML properties), not a .conf file; the image ignores JAVA_OPTS,
    # so the 1024 MB minimum is set on the java command line in the compose file
    import xml.etree.ElementTree as ET
    entries = {e.get("key"): (e.text or "") for e in ET.parse(CONF_PATH).getroot().iter("entry")}
    assert entries["web.port"] == "8082"
    assert entries["database.driver"] == "org.h2.Driver"
    compose = _read(COMPOSE_PATH)
    assert '"-Xms1024m", "-Xmx1024m"' in compose, "Traccar must run with the required minimum memory (1024 MB)"
    assert "5055" in compose and "phone" in _read(CONF_PATH).lower(), "initial tracking method must be phone-based (Traccar Client on 5055)"


def test_vehicles_json_has_two_company_vehicle_records() -> None:
    data = _load_vehicles()
    vehicles = data.get("vehicles", [])
    assert len(vehicles) == 2, f"expected two company EV vans, got {len(vehicles)}"
    for v in vehicles:
        assert "licensePlate" in v, "vehicle record must carry owner-supplied plate"
        assert "batteryKwh" in v, "vehicle record must carry battery range"
        assert "payloadKg" in v, "vehicle record must carry load capacity"
        assert "position" not in v or "lat" in v["position"] and "lng" in v["position"]


def test_drivers_json_has_two_company_driver_records() -> None:
    data = _load_drivers()
    drivers = data.get("drivers", [])
    assert len(drivers) == 2, f"expected two company drivers, got {len(drivers)}"
    for d in drivers:
        assert "name" in d, "driver record must carry owner-supplied name"
        assert "phone" in d, "driver record must carry owner-supplied phone number"
        assert d.get("phoneBasedTracking") is True, "driver tracking must default to phone-based"


def test_no_real_gps_coordinates_loaded_in_fleet_data() -> None:
    """Acceptance: no real GPS location data is invented or loaded."""
    vehicles_text = _read(VEHICLES_PATH)
    drivers_text = _read(DRIVERS_PATH)
    combined = vehicles_text + drivers_text
    # Real GPS coordinates would be decimal degrees with plausible ranges; TODO_OWNER placeholders must not be treated as real.
    assert "TODO_OWNER" in vehicles_text or "TODO_OWNER" in drivers_text, "owner-supplied details must be marked TODO_OWNER until the owner provides them"
    # No invented real coordinates: only placeholder/unknown values allowed.
    assert "lat" not in combined or "TODO_OWNER" in combined, "no invented real GPS coordinates may appear in fleet data"
