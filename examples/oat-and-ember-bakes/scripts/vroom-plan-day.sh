#!/usr/bin/env bash
# US0184: plan the day's EV routes (pickups + deliveries) for review. Nothing is dispatched.
#   scripts/vroom-plan-day.sh [day.json] [out.json]
# Uses the self-hosted VROOM (US0183, $VROOM_URL, default http://localhost:3000) when it answers; otherwise plans offline
# with src/modules/routes.ts (battery range and load checked) and says so in the output.
set -euo pipefail
cd "$(dirname "$0")/.."
DAY="${1:-data/routes/daily_routes.json}"
OUT="${2:-/tmp/vroom-route.json}"
VROOM_URL="${VROOM_URL:-http://localhost:3000}"

if curl -fsS -m 3 -o /dev/null "$VROOM_URL/health" 2>/dev/null || curl -fsS -m 3 -o /dev/null "$VROOM_URL" 2>/dev/null; then
  node --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { vroomInput, validateDay } from "./src/modules/dayPlan.ts";
    const day = JSON.parse(readFileSync(process.argv[1], "utf8"));
    const e = validateDay(day); if (e.length) { console.error(e.join("\n")); process.exit(2); }
    process.stdout.write(JSON.stringify(vroomInput(day)));' "$DAY" > "$OUT.input"
  curl -fsS -m 60 -X POST -H 'Content-Type: application/json' --data @"$OUT.input" "$VROOM_URL" > "$OUT"
  rm -f "$OUT.input"
  echo "VROOM planned the day: $OUT (review it before dispatch; nothing was dispatched)"
else
  node --input-type=module -e '
    import { readFileSync, writeFileSync } from "node:fs";
    import { planDayOffline } from "./src/modules/dayPlan.ts";
    const plan = planDayOffline(JSON.parse(readFileSync(process.argv[1], "utf8")));
    writeFileSync(process.argv[2], JSON.stringify(plan, null, 1) + "\n");
    console.log(`offline plan: ${plan.summary.routes} route(s), ${plan.summary.unassigned} job(s) not assigned`);' "$DAY" "$OUT"
  echo "VROOM is not running at $VROOM_URL: planned offline to $OUT (review it before dispatch; nothing was dispatched)"
fi
