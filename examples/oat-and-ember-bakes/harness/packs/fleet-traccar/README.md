# Fleet Traccar Harness Pack (US0152)

Epic: MF015 Harness tool and business build setup

## What this pack is for

Self-hosted Traccar server for live vehicle tracking of the company's EV fleet, before routes and delivery trips are connected.

## Pinned versions and memory

- Traccar server version: **6.17.0** (`traccar/traccar:6.17.0`)
- Database: embedded H2 file database (no external database service required for harness use)
- Minimum server memory: **1024 MB** (`-Xms1024m -Xmx1024m`)
- Recommended server memory for full stack: **16 GB** (local model + services on the owner's Mac; later a VPS/small office machine)

## Start / stop

```bash
docker compose up -d
docker compose down
```

## Traccar Client setup (driver app)

The Traccar Client is a free and open-source (Apache-2.0) Flutter app for Android and iOS by Anton Tananaev.

1. Get the Traccar Client source: https://github.com/traccar/traccar-client
2. Configure the server URL to the self-hosted server (e.g. `http://localhost:8080`).
3. Build with Flutter:

```bash
flutter pub get
flutter run
```

The client uses the demo server by default; for self-hosted use, add the device with the unique identifier shown in the app, or point the app at the self-hosted server.

## Configuration inputs

Basic vehicle, driver, geofence and alert configuration inputs (schema-check inputs):

- Vehicles: device name, unique identifier, vehicle type, capacity
- Drivers: driver name, phone number (consent-aware tracking input, TODO_OWNER: required before production use), linked vehicle
- Geofences: factory and delivery address coordinates or addresses (TODO_OWNER: coordinates needed for factory and delivery area geofences)
- Alerts: geofence enter/exit, speed, distance alerts

## Health check

```bash
python3 harness/tools/traccar/check_server.py
```

## Undo

```bash
docker compose down
# remove harness/packs/fleet-traccar if added
```
