# fleet-traccar pack (US0443)

Self-hosted [Traccar](https://www.traccar.org/) server for live rider GPS tracking.
Copied from the owner's earlier project
`oat-and-ember-bakes/harness/packs/fleet-traccar` (REUSE FIRST — do not rewrite).

## What it provides
- A Traccar server that receives positions from rider phones (Traccar Client app)
  and exposes them over its REST API (`/api/positions`, `deviceId`, `latitude`,
  `longitude`, `speed` in knots, `fixTime` ISO 8601).
- `src/modules/tracking.ts` in this project maps each Traccar `deviceId` to a
  DineFlow rider id and turns positions into `delivery.position` SSE events.

## Run
```
docker compose -f harness/packs/fleet-traccar/docker-compose.yml up -d
```

## Configure
- TODO_OWNER: rider phone numbers and Traccar device details (device id per rider)
  go into the `devices` map passed to `new DeliveryTracker(...)` — never guessed.
- TODO_OWNER: delivery zone boundaries and restaurant location come from
  `src/config/delivery.json` (see `src/modules/online-orders.ts`).

## Check
```
docker compose -f harness/packs/fleet-traccar/docker-compose.yml ps
curl -u <admin>:<password> http://localhost:8082/api/positions
```
