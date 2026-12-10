#!/bin/bash
# Make the Mac come back by itself after a power cut, with stitaP running again.
#   sudo bash ~/Documents/GitHub/tool-harness/tools/stitap-control/power-setup.sh          apply
#   sudo bash ~/Documents/GitHub/tool-harness/tools/stitap-control/power-setup.sh undo     put the defaults back
# What it does:
#   1. Power on automatically when power returns (pmset autorestart 1)
#   2. Never sleep the whole system (pmset sleep 0); the display may still sleep
#   3. Set the GPU memory limit for the 30B model at every boot (a small LaunchDaemon), so nobody has to type sudo
# Automatic login cannot be set from a script: System Settings › Users & Groups › "Automatically log in as".
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo:  sudo bash $0"; exit 1; }
GPU_PLIST=/Library/LaunchDaemons/com.stitap.gpulimit.plist
LIMIT_MB="${LIMIT_MB:-13312}"

if [ "${1:-}" = undo ]; then
  pmset -a autorestart 0
  pmset -a sleep 1
  launchctl bootout system/com.stitap.gpulimit 2>/dev/null || true
  rm -f "$GPU_PLIST"
  echo "undone: autorestart off, sleep 1 min, GPU limit back to the default at next boot"
  exit 0
fi

pmset -a autorestart 1
pmset -a sleep 0

cat > "$GPU_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.stitap.gpulimit</string>
  <key>ProgramArguments</key><array><string>/usr/sbin/sysctl</string><string>iogpu.wired_limit_mb=$LIMIT_MB</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
EOF
chown root:wheel "$GPU_PLIST"; chmod 644 "$GPU_PLIST"
plutil -lint "$GPU_PLIST" >/dev/null
launchctl bootout system/com.stitap.gpulimit 2>/dev/null || true
launchctl bootstrap system "$GPU_PLIST"

echo
pmset -g | grep -E "autorestart|^ sleep"
echo " GPU limit now: $(sysctl -n iogpu.wired_limit_mb) MB (set again at every boot)"
AUTO=$(defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser 2>/dev/null || true)
if [ -n "$AUTO" ]; then echo " automatic login: $AUTO"; else
  echo " automatic login: OFF. Turn it on: System Settings › Users & Groups › Automatically log in as › $(stat -f %Su /dev/console)"; fi
