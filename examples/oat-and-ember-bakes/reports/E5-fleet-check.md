# E5 fleet tracking and routing — check report

Run: 2026-11-22 23:26 UTC · result: PASS · criteria: harness/business/E5/fleet-tracking-routing.md

| Result | Criterion | Command | Output |
|---|---|---|---|
| PASS | 1 Traccar setup (US0181) | `python3 -m pytest fleet/traccar -q` | 5 passed in 0.01s |
| PASS | 2 Geofences and alert rules (US0185) | `python3 -m pytest fleet/geofences -q` | 6 passed in 0.51s |
| PASS | 3 OSRM + VROOM routing stack (US0183) | `python3 -m pytest routing/test_vroom_osrm.py -q` | 8 passed in 0.03s |
| PASS | 3 Routing pack check (US0154) | `python3 harness/tools/route_plan/check_osrm.py` | OSRM + VROOM routing check PASSED |
| PASS | 4 Daily routes within range and load (US0184) | `python3 -m pytest routing/test_plan_day.py -q` | 7 passed in 0.47s |
| PASS | 5 Tracking and routing together (e2eE5) | `npm test --silent -- e2eE5` | ℹ pass 25 ℹ fail 0 |

Live services: not run: Traccar (http://localhost:8082) and VROOM (http://localhost:3000) are not running (Docker is not installed).

Open owner inputs (TODO_OWNER): factory, vendor and delivery locations; vehicle battery range and load; plates, drivers and phones; alert channels; approval of the 534 MB map download; Docker install.
