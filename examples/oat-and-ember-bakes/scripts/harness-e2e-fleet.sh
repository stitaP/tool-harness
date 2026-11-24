#!/usr/bin/env bash
# US0186: end-to-end check of fleet tracking and routing (epic E5). Pass criteria: harness/business/E5/fleet-tracking-routing.md
# Runs every E5 check, writes reports/E5-fleet-check.md, exits 0 only when all pass.
set -uo pipefail
cd "$(dirname "$0")/.."
REPORT=reports/E5-fleet-check.md
declare -a ROWS
fail=0
check() {   # check <criterion> <command…>
  local name="$1"; shift
  local out; out=$("$@" 2>&1); local code=$?
  local last; last=$(printf '%s\n' "$out" | grep -E "passed|failed|PASSED|FAILED|^ℹ (pass|fail)" | tail -2 | tr '\n' ' ' | sed 's/ *$//')
  if [ $code -eq 0 ]; then ROWS+=("| PASS | $name | \`$*\` | ${last:-ok} |"); else ROWS+=("| FAIL | $name | \`$*\` | exit $code ${last} |"); fail=1; printf '%s\n' "$out" | tail -20 >&2; fi
}
check "1 Traccar setup (US0181)" python3 -m pytest fleet/traccar -q
check "2 Geofences and alert rules (US0185)" python3 -m pytest fleet/geofences -q
check "3 OSRM + VROOM routing stack (US0183)" python3 -m pytest routing/test_vroom_osrm.py -q
check "3 Routing pack check (US0154)" python3 harness/tools/route_plan/check_osrm.py
check "4 Daily routes within range and load (US0184)" python3 -m pytest routing/test_plan_day.py -q
check "5 Tracking and routing together (e2eE5)" npm test --silent -- e2eE5

live="not run: Traccar (http://localhost:8082) and VROOM (http://localhost:3000) are not running (Docker is not installed)"
if curl -fsS -m 3 -o /dev/null http://localhost:8082 2>/dev/null && curl -fsS -m 3 -o /dev/null http://localhost:3000 2>/dev/null; then
  live="services answer: run scripts/traccar-geofence-setup.sh (with TRACCAR_TOKEN) and scripts/vroom-plan-day.sh for the live round"
fi

{
  echo "# E5 fleet tracking and routing — check report"
  echo
  echo "Run: $(date -u '+%Y-%m-%d %H:%M UTC') · result: $([ $fail -eq 0 ] && echo PASS || echo FAIL) · criteria: harness/business/E5/fleet-tracking-routing.md"
  echo
  echo "| Result | Criterion | Command | Output |"
  echo "|---|---|---|---|"
  printf '%s\n' "${ROWS[@]}"
  echo
  echo "Live services: $live."
  echo
  echo "Open owner inputs (TODO_OWNER): factory, vendor and delivery locations; vehicle battery range and load; plates, drivers and phones; alert channels; approval of the 534 MB map download; Docker install."
} > "$REPORT"
cat "$REPORT"
exit $fail
