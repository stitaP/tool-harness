# MeshTalk: messaging over internet, bluetooth, GPS and phone signal

MeshTalk is a chat app that keeps people in touch when the internet is down: it sends messages over the internet when
available, over Bluetooth Low Energy mesh between nearby phones, by SMS over the phone signal, and shares GPS position
for meet-up and SOS. End-to-end encrypted on every path.


## Tech stack and constraints
- Node.js 22+ server, ES modules, no framework: `node:http`, `node:sqlite` for data, `node:test` for tests. No paid services
  and no API keys in the repository; any outside service sits behind an adapter with a fake for tests.
- Front end: plain HTML, CSS and JavaScript modules in `public/`, responsive for phone, tablet and desktop, installable PWA.
- Pure logic in `src/` with a test in `tests/` for every module (`node --test`).
- Original name, look and icons: do not copy any existing product's branding, layout, artwork or trademarks.
- Reuse first: earlier stitaP projects (the cookie company, DineFlow, GridSight and the harness's own tools) already have
  accounts, sessions, payments (UPI test mode), live updates (SSE), GPS tracking, a tutorial recorder and office file readers;
  copy and adapt them before writing new code.

## Features
### 1. Messaging core
- Contacts by QR code exchange; one-to-one and group chats; text, voice notes, photos, location pins; delivery and read
  receipts; offline queue with retry.
- End-to-end encryption: X25519 key agreement and AES-256-GCM (node:crypto / WebCrypto), double-ratchet style key update
  per message, safety numbers.
### 2. Transports (each behind an interface with a simulator for tests)
- Internet: WebSocket relay server written in the project (store-and-forward for offline users).
- Bluetooth LE mesh: message packets with TTL and de-duplication, flooding with hop limits, store-carry-forward between
  phones (Web Bluetooth where the browser allows; a native bridge spec for Android/iOS; a mesh simulator with 50 virtual
  phones for tests).
- Phone signal: SMS fallback through a gateway adapter (compressed, encrypted, split into parts and reassembled).
- Transport selection: best available path per message, failover, cost and battery awareness.
### 3. Location
- Share live GPS location for a time, meet-up point, SOS broadcast over every transport with position, offline map tiles
  cache.
### 4. App
- PWA for phones and desktop; dark mode; notifications.
## Definition of done
- `node --test` passes; `node server.mjs --port 4710` serves the app and relay; an end-to-end test sends an encrypted
  message over the internet path, then with the internet off delivers one across a simulated 6-hop Bluetooth mesh, then
  falls back to the SMS adapter, and an SOS with position reaches every contact.
