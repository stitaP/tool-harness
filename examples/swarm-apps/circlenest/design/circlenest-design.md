# CircleNest: a small social network

CircleNest is a basic social network: profiles, friends and followers, a news feed, posts with photos and videos,
comments, reactions, groups, events, pages, messages and notifications, on phone and desktop.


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
### 1. People
- Sign up and log in, profiles with photo and bio, friend requests and follows, blocking, privacy per post (public,
  friends, only me).
### 2. Feed and posts
- Text, photo and video posts (uploads with size limits and thumbnails via ffmpeg), link previews (Open Graph), hashtags,
  mentions, reactions, threaded comments, shares, saved posts. Feed ranking by recency, affinity and engagement, no ads.
### 3. Groups, events, pages
- Groups (public/private, admins, rules, join requests), events (RSVP, reminders), pages for businesses with followers.
### 4. Messages and notifications
- One-to-one and group chat over WebSocket written in the project, typing indicators, read receipts; notifications
  centre and web push.
### 5. Safety
- Report content, moderation queue, word filters, rate limits, account recovery by email adapter.
## Definition of done
- `node --test` passes; `node server.mjs --port 4709` serves the app; an end-to-end test creates three users who become
  friends, posts with a photo, comments, reacts, joins a group, RSVPs to an event, chats, and a reported post reaches the
  moderation queue.
