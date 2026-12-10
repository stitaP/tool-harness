#!/bin/bash
# Install stitaP Control as a login service: it starts when you log in and macOS restarts it if it ever stops.
#   bash ~/Documents/GitHub/tool-harness/tools/stitap-control/install.sh            install / reinstall
#   bash ~/Documents/GitHub/tool-harness/tools/stitap-control/install.sh uninstall  remove the service
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/com.stitap.control.plist"
LABEL="gui/$(id -u)/com.stitap.control"
launchctl bootout "$LABEL" 2>/dev/null || true
pkill -f "$DIR/server.mjs" 2>/dev/null || true
for p in $(lsof -ti tcp:7430 -sTCP:LISTEN 2>/dev/null); do kill "$p" 2>/dev/null || true; done   # a copy started by hand
sleep 1
if [ "${1:-}" = uninstall ]; then rm -f "$PLIST"; echo "removed"; exit 0; fi

NODE="$(command -v node)"
mkdir -p "$HOME/.stitap-control" "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.stitap.control</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/server.mjs</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>LANG</key><string>en_US.UTF-8</string>
    <key>SHELL</key><string>/bin/zsh</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HOME/.stitap-control/server.log</string>
  <key>StandardErrorPath</key><string>$HOME/.stitap-control/server.log</string>
</dict>
</plist>
EOF
plutil -lint "$PLIST" >/dev/null
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 2
if curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:7430/ | grep -q 200; then
  echo "stitaP Control is running: http://127.0.0.1:7430/  (log: ~/.stitap-control/server.log)"
else
  echo "did not start; see ~/.stitap-control/server.log"; tail -20 "$HOME/.stitap-control/server.log"; exit 1
fi
