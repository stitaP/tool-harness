# E5 — fleet tracking and routing: end-to-end check (US0186)

Run: `bash scripts/harness-e2e-fleet.sh` (exit 0 = pass). It writes `reports/E5-fleet-check.md`.

## Pass criteria

| # | Criterion | How it is checked |
|---|---|---|
| 1 | Traccar is set up correctly: web/API on 8082, Traccar Client on 5055, `conf/traccar.xml`, 1024 MB | `pytest fleet/traccar -q` (US0181) |
| 2 | Geofences for factory, vendor pickup and delivery, and enter/exit alert rules, in Traccar's API; nothing created while locations are TODO_OWNER | `pytest fleet/geofences -q` (US0185) |
| 3 | OSRM + VROOM pinned to published images, real OSRM steps, map download only with owner approval | `pytest routing/test_vroom_osrm.py -q` and `python3 harness/tools/route_plan/check_osrm.py` (US0183, US0154) |
| 4 | One route per van combining pickups and deliveries within battery range and load; plans are never dispatched | `pytest routing/test_plan_day.py -q` (US0184) |
| 5 | Together: a van's Traccar position shows in the fleet, is detected inside the vendor geofence, the day's route stops match the geofences, and a routing constraint failure is reported and keeps the epic incomplete | `npm test -- e2eE5` (`harness/e2e/e5.test.ts`) |

## What this check does not cover yet

- **Live services.** Docker is not installed, so Traccar, OSRM and VROOM are not started. Positions are Traccar's own
  Position JSON fed in by the test; routes come from the day planner's offline path. When Docker is installed: run
  `ALLOW_DOWNLOAD=yes scripts/vroom-osrm-setup.sh`, start Traccar with `docker compose -f docker-compose.traccar.yml up -d`,
  then this script again — the live checks below run when the services answer.
- **Owner inputs (TODO_OWNER).** Factory, vendor and delivery locations; vehicle battery range and load; number plates,
  drivers and phones; alert channels beyond Traccar's web notifications; approval of the 534 MB map download.
