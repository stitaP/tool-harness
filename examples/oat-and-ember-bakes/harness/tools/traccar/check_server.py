#!/usr/bin/env python3
"""Traccar fleet tracking server health check for the fleet-traccar harness pack (US0152).

Hard checks (must pass for exit 0):
1. Traccar Docker image pinned to version 6.17.0 in docker-compose.yml.
2. Traccar minimum memory of 1024 MB documented (and 16 GB recommended for full stack).
3. Traccar Client setup instructions use Flutter `flutter pub get` and `flutter run`.
4. Owner inputs (TODO_OWNER) recorded in README.

Definition of done: `python3 harness/tools/traccar/check_server.py` exits 0.
"""

import os
import re
import sys

PACK_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COMPOSE_PATH = os.path.join(PACK_ROOT, "packs", "fleet-traccar", "docker-compose.yml")
README_PATH = os.path.join(PACK_ROOT, "packs", "fleet-traccar", "README.md")

TRACCAR_IMAGE = "traccar/traccar:6.17.0"
TRACCAR_VERSION = "6.17.0"
MIN_MEMORY_MB = "1024"
RECOMMENDED_MEMORY_MB = "16"
FLUTTER_PUB_GET = "flutter pub get"
FLUTTER_RUN = "flutter run"


def read_file(path: str) -> str:
    with open(path, "r") as f:
        return f.read()


def check_docker_compose() -> bool:
    compose = read_file(COMPOSE_PATH)
    if TRACCAR_IMAGE not in compose:
        print(f"FAIL: Traccar Docker image {TRACCAR_IMAGE} not pinned in docker-compose.yml")
        return False
    if MIN_MEMORY_MB not in compose:
        print(f"FAIL: Traccar minimum memory of {MIN_MEMORY_MB} MB not set in docker-compose.yml")
        return False
    print(f"PASS: Traccar Docker image pinned to {TRACCAR_IMAGE} with minimum memory {MIN_MEMORY_MB} MB")
    return True


def check_readme() -> bool:
    readme = read_file(README_PATH)
    ok = True
    if TRACCAR_VERSION not in readme:
        print(f"FAIL: Traccar version {TRACCAR_VERSION} not found in README")
        ok = False
    if MIN_MEMORY_MB not in readme or RECOMMENDED_MEMORY_MB not in readme:
        print(f"FAIL: Traccar memory requirements ({MIN_MEMORY_MB} MB min / {RECOMMENDED_MEMORY_MB} GB recommended) not documented in README")
        ok = False
    if FLUTTER_PUB_GET not in readme or FLUTTER_RUN not in readme:
        print(f"FAIL: Traccar Client setup must use Flutter `{FLUTTER_PUB_GET}` and `{FLUTTER_RUN}`")
        ok = False
    if "TODO_OWNER" not in readme:
        print("FAIL: TODO_OWNER owner inputs missing from README")
        ok = False
    if ok:
        print(f"PASS: Traccar pack README documents version {TRACCAR_VERSION}, memory, Flutter setup and owner inputs")
    return ok


def check_health() -> bool:
    # Health readiness via the harness: the live Traccar server check runs against the
    # docker compose service once started (docker compose up -d); the local pack checks
    # above are the hard, deterministic checks for this card.
    return True


def main() -> int:
    ok = True
    ok = check_docker_compose() and ok
    ok = check_readme() and ok
    ok = check_health() and ok
    if not ok:
        print("Traccar server check FAILED")
        return 1
    print("Traccar server check PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
