#!/bin/sh
# stitaP starter for macOS and Linux: ./start.sh --help
# Checks for Node.js, then hands over to agent/scripts/start.mjs (all the logic lives there, shared with start.ps1).
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node.js 22 LTS first:"
  echo "  macOS:  brew install node          (https://brew.sh)"
  echo "  Linux:  https://nodejs.org/en/download  (or your package manager)"
  exit 1
fi
exec node agent/scripts/start.mjs "$@"
