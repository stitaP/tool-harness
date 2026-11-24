#!/usr/bin/env bash
# US0183: prepare OSRM road data for Southern India and start OSRM + VROOM.
#   scripts/vroom-osrm-setup.sh --plan        print what it would do (no download, no Docker)
#   ALLOW_DOWNLOAD=yes scripts/vroom-osrm-setup.sh   download (534 MB, owner-approved), verify, prepare, start
# Steps follow the OSRM README: osrm-extract (car profile) → osrm-partition → osrm-customize → osrm-routed --algorithm mld.
set -euo pipefail
cd "$(dirname "$0")/.."

OSRM_IMAGE="ghcr.io/project-osrm/osrm-backend:v26.11.0-debian"
VROOM_IMAGE="ghcr.io/vroom-project/vroom-docker:v1.15.0"
EXTRACT_URL="https://download.geofabrik.de/asia/india/southern-zone/southern-zone-latest.osm.pbf"
DATA_DIR="data/maps"
NAME="southern-zone"
PBF="$DATA_DIR/$NAME.osm.pbf"

steps() {
  echo "1. download $EXTRACT_URL (534 MB) to $PBF and check it against $EXTRACT_URL.md5 (newest dated build if latest is not published yet)"
  echo "2. docker run --rm -v \$PWD/$DATA_DIR:/data $OSRM_IMAGE osrm-extract -p /opt/car.lua /data/$NAME.osm.pbf"
  echo "3. docker run --rm -v \$PWD/$DATA_DIR:/data $OSRM_IMAGE osrm-partition /data/$NAME.osrm"
  echo "4. docker run --rm -v \$PWD/$DATA_DIR:/data $OSRM_IMAGE osrm-customize /data/$NAME.osrm"
  echo "5. docker compose -f docker-compose.vroom-osrm.yml up -d   (OSRM on :5000, VROOM $VROOM_IMAGE on :3000)"
}

if [ "${1:-}" = "--plan" ]; then steps; exit 0; fi

if [ "${ALLOW_DOWNLOAD:-}" != "yes" ]; then
  echo "This downloads the OpenStreetMap Southern Zone extract (534 MB) and needs the owner's approval." >&2
  echo "Approve by running: ALLOW_DOWNLOAD=yes $0     (see --plan for the steps)" >&2
  exit 3
fi
command -v docker >/dev/null || { echo "Docker is not installed: install it first (needs the owner's password)." >&2; exit 4; }

mkdir -p "$DATA_DIR"
if [ ! -s "$PBF" ]; then
  URL="$EXTRACT_URL"
  # "-latest" redirects to today's build, which 404s while Geofabrik is still publishing it: fall back to the newest
  # dated build that has a checksum file
  if ! curl -fsIL "$URL" >/dev/null; then
    base="${EXTRACT_URL%/*}"
    dated=$(curl -fsL "$base/" | grep -oE "$NAME-[0-9]{6}\.osm\.pbf\.md5" | sort -u | tail -2 | head -1)
    [ -n "$dated" ] || { echo "no dated build found at $base/" >&2; exit 6; }
    URL="$base/${dated%.md5}"
    echo "latest build not published yet; using $URL" >&2
  fi
  curl -fL --retry 3 -o "$PBF.part" "$URL"
  want=$(curl -fsL "$URL.md5" | awk '{print $1}')
  have=$( (md5sum "$PBF.part" 2>/dev/null || md5 -r "$PBF.part") | awk '{print $1}')
  [ "$want" = "$have" ] || { echo "checksum mismatch: expected $want, got $have" >&2; rm -f "$PBF.part"; exit 5; }
  mv "$PBF.part" "$PBF"
fi
docker run --rm -v "$PWD/$DATA_DIR:/data" "$OSRM_IMAGE" osrm-extract -p /opt/car.lua "/data/$NAME.osm.pbf"
docker run --rm -v "$PWD/$DATA_DIR:/data" "$OSRM_IMAGE" osrm-partition "/data/$NAME.osrm"
docker run --rm -v "$PWD/$DATA_DIR:/data" "$OSRM_IMAGE" osrm-customize "/data/$NAME.osrm"
docker compose -f docker-compose.vroom-osrm.yml up -d
echo "OSRM: http://localhost:5000/route/v1/driving/83.2185,17.6868;83.3013,17.7231  VROOM: http://localhost:3000"
