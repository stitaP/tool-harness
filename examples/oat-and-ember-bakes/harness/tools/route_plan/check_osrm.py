#!/usr/bin/env python3
"""OSRM + VROOM routing harness check for the routing-vroom-osrm harness pack (US0154).

Hard checks (must pass for exit 0):
1. OSRM service uses the pinned OSRM backend image (ghcr.io/project-osrm/osrm-backend:v26.11.0-debian).
2. VROOM service uses the pinned VROOM image (ghcr.io/vroom-project/vroom-docker:v1.15.0).
3. VROOM consumes OSRM (VROOM_ROUTER=osrm and config/vroom/config.yml routes to the osrm service on port 5000).

The pack's docker-compose.yml includes the project's docker-compose.vroom-osrm.yml (US0183); included files are read
too. US0183 replaced the earlier image names (ghcr.io/osrm/osrm-backend:5.27.0, kartoza/vroom:0.24.0), which were not
published images.
4. No Google Maps dependency is introduced in the pack.
5. README documents that VROOM consumes OSRM roads and records owner inputs (TODO_OWNER).

Definition of done: `python3 harness/tools/route_plan/check_osrm.py` exits 0.
"""

import os
import re
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COMPOSE_PATH = os.path.join(PACK_ROOT, "packs", "routing-vroom-osrm", "docker-compose.yml")
README_PATH = os.path.join(PACK_ROOT, "packs", "routing-vroom-osrm", "README.md")
VROOM_CONF = os.path.join(os.path.dirname(PACK_ROOT), "config", "vroom", "config.yml")

OSRM_IMAGE = "ghcr.io/project-osrm/osrm-backend:v26.11.0-debian"
OSRM_VERSION = "v26.11.0"
VROOM_IMAGE = "ghcr.io/vroom-project/vroom-docker:v1.15.0"
VROOM_VERSION = "v1.15.0"


def read_compose(path: str) -> str:
    """The compose file plus every file it includes (include: - <relative path>)."""
    text = read_file(path)
    out = [text]
    for inc in re.findall(r"^\s*-\s*(\S+\.ya?ml)\s*$", text.split("include:", 1)[1] if "include:" in text else "", re.M):
        out.append(read_compose(os.path.normpath(os.path.join(os.path.dirname(path), inc))))
    return "\n".join(out)


def read_file(path: str) -> str:
    with open(path, "r") as f:
        return f.read()


def check_docker_compose() -> bool:
    compose = read_compose(COMPOSE_PATH)
    ok = True
    if OSRM_IMAGE not in compose:
        print(f"FAIL: OSRM Docker image {OSRM_IMAGE} not pinned in docker-compose.yml")
        ok = False
    else:
        print(f"PASS: OSRM Docker image pinned to {OSRM_IMAGE}")
    if VROOM_IMAGE not in compose:
        print(f"FAIL: VROOM Docker image {VROOM_IMAGE} not pinned in docker-compose.yml")
        ok = False
    else:
        print(f"PASS: VROOM Docker image pinned to {VROOM_IMAGE}")
    conf = read_file(VROOM_CONF) if os.path.exists(VROOM_CONF) else ""
    if "VROOM_ROUTER=osrm" not in compose or not re.search(r"osrm:\s*\n\s*car:\s*\n\s*host:\s*'osrm'\s*\n\s*port:\s*'5000'", conf):
        print("FAIL: VROOM must use the osrm router and point at the osrm service on port 5000 (config/vroom/config.yml)")
        ok = False
    else:
        print("PASS: VROOM consumes OSRM at osrm:5000")
    if "google_maps" in compose.lower() or "maps.googleapis" in compose.lower() or "google maps api" in compose.lower():
        print("FAIL: Google Maps dependency found in docker-compose.yml")
        ok = False
    if ok:
        print("PASS: OSRM and VROOM containers configured with pinned versions and VROOM consumes OSRM")
    return ok


def check_readme() -> bool:
    readme = read_file(README_PATH)
    ok = True
    if OSRM_VERSION not in readme or VROOM_VERSION not in readme:
        print(f"FAIL: OSRM version {OSRM_VERSION} / VROOM version {VROOM_VERSION} not found in README")
        ok = False
    if "TODO_OWNER" not in readme:
        print("FAIL: TODO_OWNER owner inputs missing from README")
        ok = False
    if "VROOM consumes OSRM" not in readme and "VROOM consumes OSRM roads" not in readme:
        print("FAIL: README must document that VROOM consumes OSRM roads")
        ok = False
    if ok:
        print(f"PASS: routing pack README documents OSRM {OSRM_VERSION}, VROOM {VROOM_VERSION}, VROOM consumes OSRM and owner inputs")
    return ok


def check_no_google_maps() -> bool:
    compose = read_compose(COMPOSE_PATH)
    readme = read_file(README_PATH)
    combined = compose + readme
    if "google_maps" in combined.lower() or "maps.googleapis" in combined.lower() or "google maps api" in combined.lower():
        print("FAIL: Google Maps dependency found in routing pack files")
        return False
    print("PASS: No Google Maps dependency in routing pack")
    return True


def main() -> int:
    ok = True
    ok = check_docker_compose() and ok
    ok = check_readme() and ok
    ok = check_no_google_maps() and ok
    if not ok:
        print("OSRM + VROOM routing check FAILED")
        return 1
    print("OSRM + VROOM routing check PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
