#!/usr/bin/env bash
# US0185: create the Traccar geofences and alert rules and link them to the vans.
#   scripts/traccar-geofence-setup.sh --plan      show the requests (no server needed)
#   TRACCAR_TOKEN=… [TRACCAR_URL=http://localhost:8082] [TRACCAR_GROUP_ID=…] scripts/traccar-geofence-setup.sh
# Refuses while any location is TODO_OWNER (exit 3): nothing is created from invented data.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-apply}"
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { applyToTraccar, createRequests, pendingInputs } from "./src/modules/geofences.ts";
  const fences = JSON.parse(readFileSync("config/traccar.geofences.json", "utf8")).geofences;
  const alerts = JSON.parse(readFileSync("config/traccar.alerts.json", "utf8")).alerts;
  const pending = pendingInputs(fences);
  if (pending.length) { console.error(`pending owner input: locations for ${pending.join(", ")} (TODO_OWNER in config/traccar.geofences.json); nothing created`); process.exit(3); }
  if (process.argv[1] === "--plan") { for (const r of createRequests(fences, alerts)) console.log(r.method, r.path, JSON.stringify(r.body)); process.exit(0); }
  const token = process.env.TRACCAR_TOKEN;
  if (!token) { console.error("set TRACCAR_TOKEN (a Traccar user token: Settings → Preferences → Token)"); process.exit(4); }
  const url = process.env.TRACCAR_URL ?? "http://localhost:8082";
  const groupId = process.env.TRACCAR_GROUP_ID ? Number(process.env.TRACCAR_GROUP_ID) : undefined;
  const r = await applyToTraccar(fences, alerts, { url, token, groupId });
  console.log(`created ${r.geofences.length} geofence(s), ${r.notifications.length} alert rule(s), ${r.links} link(s) on ${url}`);
' -- "$MODE"
