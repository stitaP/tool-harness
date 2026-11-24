# Oat & Ember console and team app

One local web app for running Oat & Ember Bakes, built on the company's own modules (`src/`, `services/`, `packages/`,
`harness/`). Everything runs on the owners' Mac with sample data until the owners approve going live.

## Start

```bash
node apps/console/server.mjs                 # this Mac only
node apps/console/server.mjs --host 0.0.0.0  # also phones on the same Wi-Fi (owners decide)
```

- Desktop console (owner): <http://127.0.0.1:4500/>
- Team app (phones): <http://127.0.0.1:4500/m/> — on a phone use the Mac's Wi-Fi address, e.g. `http://192.168.1.20:4500/m/`,
  then "Add to home screen" (iPhone: Share → Add to Home Screen; Android: Install app).
- Route planning uses VROOM + OSRM in Docker (`docker compose -f docker-compose.vroom-osrm.yml up -d`, `OSRM_MAP=vizag`);
  without them the console plans with the offline estimate.

## Accounts

- The **first account** created becomes the **owner**.
- Everyone else registers with their mobile number or email and picks their team; the owner approves them in the team
  app (People) before they can sign in. The owner can change a person's team or switch an account off at once.
- Passwords are stored as scrypt hashes with a salt per user (`data/console/users.json`, git-ignored, readable only by
  the owner's Mac account). Sessions last 12 hours.

## Team apps

| Team | What they do in the app |
|---|---|
| Sales | Take orders (UPI link, mark paid), leads / retailers / distributors, CRM dashboard, monthly targets and leaderboard |
| Customer support | Tickets with a 4-hour first-reply rule, chat assistant, order lookup with the delivery code, refund requests |
| Finance | Today's money (GST inside), mark payments, match the bank statement, approve refunds and record them |
| Procurement | Live reverse auctions (phone bids), vendors, lab reports (upload or photograph), pickups |
| Delivery | Deliveries for paid orders, start, delivery code at the door, not-delivered reasons, the route map |
| Transportation | Vans, route planning on real roads, pickups to vans, vendor transport steps |
| Owner | Everything above, People (approvals, roles), CRM dashboard, and "view as" any team |

Every action is checked on the server against the person's role (`apps/console/auth.mjs`, `PERMS`).

## Still owner inputs

The company UPI ID, GSTIN and FSSAI numbers (shown as pending), vans and drivers, geofence locations, alert channels,
the chat model, and the approval to deploy beyond this Mac. See Settings in the console.

## Tutorials

`media/tutorials/` records the tutorial videos from the running app (`node media/tutorials/run.mjs c01 …`, `m01 …`).
