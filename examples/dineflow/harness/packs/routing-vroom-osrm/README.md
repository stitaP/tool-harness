# routing-vroom-osrm pack (US0443)

Self-hosted [VROOM](https://github.com/VROOM-Project/vroom) route optimiser on
[OSRM](http://project-osrm.org/) roads, with the OpenStreetMap extract of the
Southern Zone of India (includes Andhra Pradesh and Telangana). No Google Maps.
Copied from the owner's earlier project
`oat-and-ember-bakes/harness/packs/routing-vroom-osrm` (REUSE FIRST — do not write
a replacement).

## What it provides
- OSRM road network + travel times for the delivery zone.
- VROOM multi-stop route planning for delivery runs.
- Until Docker runs here, `src/modules/routes.ts` estimates route time as
  straight-line (haversine) x `ROAD_FACTOR` at `AVG_DELIVERY_KMH` — the ETA
  source used by `src/modules/tracking.ts`.

## Run
```
docker compose -f harness/packs/routing-vroom-osrm/docker-compose.yml up -d
```

## Configure
- TODO_OWNER: route / ETA source configuration — which OSRM extract file sits in
  `./data` and which profile (car) is used. Never guessed.
- TODO_OWNER: delivery zone boundaries and restaurant location (see
  `src/config/delivery.json`).

## Check
```
docker compose -f harness/packs/routing-vroom-osrm/docker-compose.yml ps
curl "http://localhost:5000/route/v1/driving/83.2185,17.6868;83.23,17.69?overview=false"
```
