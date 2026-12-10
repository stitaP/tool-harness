# stitaP Control

A phone-friendly web page for running the stitaP agent on this Mac while you are away.

- **Agent** and **Kanban** (bottom bar): the full stitaP dashboard, the same one as on the desktop (chats, kanban, projects,
  folders, tickets, skills, MCP, RAG, settings), proxied at `/agent/` behind this page's login. The agent token is added on
  the Mac, so the phone only needs this password. The dashboard's ☰ menu has "⌂ Control" to come back.
- **App**: on the phone, open the address and use the browser menu › Install app / Add to Home screen. It opens full screen,
  with shortcuts (long-press the icon) for Agent chat, Kanban board and Terminal.
- **Status**: Start, Restart, Shut down the stitaP stack (model server + agent server); restart only the agent server; launcher choice; kanban counts, working cards, Run/Stop/Resume workers; memory, disk, GPU limit; event log.
- **Terminal**: real Mac terminal (zsh) in tmux sessions; `+ Claude` opens Claude Code in a chosen folder. Sessions keep running when the phone disconnects. Key row for Esc, Tab, ⇧Tab, Ctrl, arrows, ^C; a command line under it for easy typing on a phone.
- **Scripts**: saved commands with Run buttons. "Background job" shows the output; "Terminal" opens it in a session (for sudo and prompts). Add, edit and delete from the page.

It runs apart from stitaP (port 7430), so it can restart stitaP when stitaP dies. The stack runs in the tmux session `stitap`; closing a Terminal window no longer stops it. With **Auto-restart** on, it restarts the stack when the launcher exits by itself (at most 3 times in 30 minutes) and restarts only the agent server when it dies while the model is up.

## Install

```
bash ~/Documents/GitHub/tool-harness/tools/stitap-control/install.sh        # login service, restarted by macOS if it stops
cat ~/.stitap-control/FIRST-PASSWORD.txt                     # first password (change it on the page: ⋯ › Change password)
```

## Reach it from the phone (Tailscale)

1. Install Tailscale on the Mac and on the phone, and log in to the same account on both.
2. On the Mac: `tailscale serve --bg 7430`. It prints an address like `https://ps-mac-mini.tailXXXX.ts.net`.
3. Add that host to `~/.stitap-control/config.json`: `"origins": ["ps-mac-mini.tailXXXX.ts.net"]`, then rerun `install.sh`
   (only needed if buttons answer "bad origin").
4. Open the address on the phone, log in, then browser menu › Add to Home screen.

The server listens on 127.0.0.1 only; Tailscale brings phone traffic to it over an encrypted tunnel. Nothing is opened on your router.

## Files

- `server.mjs` server, `pty-bridge.py` terminal bridge, `tmux.conf`, `public/` page
- `~/.stitap-control/` config.json (password hash, sessions), state.json, scripts.json, runs/ (script output), server.log

## After a Mac reboot

The service starts at login (turn on automatic login, and System Settings › Energy › "Start up automatically after a power failure").
The GPU limit for the 30B model resets on reboot: the Status page shows a warning with a "Fix it" button (asks your sudo password in a terminal).
