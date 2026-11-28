# Routing VROOM + OSRM Harness Pack (US0154)

Epic: MF015 Harness tool and business build setup

## What this pack is for

Self-hosted VROOM route optimiser on OSRM roads, with the OpenStreetMap Southern Zone extract of India (which includes Andhra Pradesh and Telangana), before daily EV routes can be planned. No Google Maps.

## Pinned versions and memory

Verified on ghcr.io (2026-11-23, US0183 corrected the earlier, unverified image names):

- OSRM backend: **v26.11.0** (`ghcr.io/project-osrm/osrm-backend:v26.11.0-debian`), MLD algorithm
- VROOM: **v1.15.0** (`ghcr.io/vroom-project/vroom-docker:v1.15.0`), router `osrm`
- Map: Geofabrik Southern Zone extract, 534 MB (`southern-zone-latest.osm.pbf`, checksum in `.md5`), OpenStreetMap data under ODbL
- Memory: preparing a ~550 MB extract takes about 30 minutes (OSRM README) and several GB of RAM; run it when Flint is not using the Mac

## Files

- `docker-compose.vroom-osrm.yml` (project root): the OSRM and VROOM services. This pack's `docker-compose.yml` includes it.
- `config/vroom/config.yml`: VROOM (vroom-express) settings; `routingServers.osrm.car` points at the `osrm` service on port 5000.
- `config/vroom/routing_config.json`: shared settings for the app (URLs, dataset, map source, vehicle limits).
- `scripts/vroom-osrm-setup.sh`: downloads, verifies and prepares the map, then starts the stack.

## Setup (needs Docker and the owner's approval for the 534 MB download)

```bash
scripts/vroom-osrm-setup.sh --plan          # show the steps, nothing is downloaded
ALLOW_DOWNLOAD=yes scripts/vroom-osrm-setup.sh
```

The script follows the OSRM README: `osrm-extract -p /opt/car.lua` → `osrm-partition` → `osrm-customize` → `osrm-routed --algorithm mld /data/southern-zone.osrm`.

## Start / stop

```bash
docker compose -f docker-compose.vroom-osrm.yml up -d
docker compose -f docker-compose.vroom-osrm.yml down
```

## Health check

```bash
python3 harness/tools/route_plan/check_osrm.py
```

## Sample route check

OSRM (Sample Nagar to MVP Colony, Visakhapatnam; coordinates are longitude,latitude):

```bash
curl "http://localhost:5000/route/v1/driving/83.2185,17.6868;83.3013,17.7231?overview=false"
```

VROOM (one van, two jobs):

```bash
curl -X POST http://localhost:3000 -H 'Content-Type: application/json' \
  -d '{"vehicles":[{"id":1,"start":[83.205,17.684],"end":[83.205,17.684]}],"jobs":[{"id":1,"location":[83.2185,17.6868]},{"id":2,"location":[83.3013,17.7231]}]}'
```

## VROOM consumes OSRM roads

VROOM is pointed at the self-hosted OSRM backend (`VROOM_ROUTER=osrm`, `routingServers.osrm.car` = `osrm:5000`). VROOM plans routes over OSRM road graph data; there is no Google Maps dependency.

## Owner inputs (TODO_OWNER)

- Approval to download the Southern Zone extract (534 MB) and to install Docker (TODO_OWNER).
- Vehicle battery range and load capacity (TODO_OWNER: required before production routes; `config/vroom/routing_config.json` vehicle_limits).
- Daily pickup and delivery addresses or coordinates for the factory, vendors and delivery areas (TODO_OWNER).

## Undo

```bash
docker compose -f docker-compose.vroom-osrm.yml down
rm -f data/maps/southern-zone.*
```
