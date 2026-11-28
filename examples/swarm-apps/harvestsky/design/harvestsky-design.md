# HarvestSky: weather-based planting and harvesting

HarvestSky tells farmers and gardeners when to sow, irrigate, spray and harvest each crop from weather forecasts, soil and
crop growth models, and sends alerts before rain, frost or heat.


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
### 1. Farms and plots
- Farms with plots drawn on a map (polygon area), soil type, irrigation, crops with variety and sowing date.
### 2. Weather
- Forecast and history through a weather adapter (Open-Meteo style JSON; a fake for tests): temperature, rain, humidity,
  wind, solar radiation, evapotranspiration (FAO-56 Penman-Monteith computed in the project).
### 3. Crop models
- Growing degree days per crop, growth stages, expected harvest window; water balance and irrigation advice; disease risk
  rules (leaf wetness and temperature); spray windows (wind, rain-free hours); harvest readiness score combining stage,
  forecast rain and heat.
- Crop library for at least 15 crops (rice, wheat, maize, tomato, potato, onion, chilli, cotton, sugarcane, mango, banana,
  groundnut, soybean, mustard, tea) with base temperatures and stage lengths cited from agronomy sources.
### 4. Calendar and alerts
- A task calendar per plot (sow, irrigate, fertilise, spray, harvest) that updates when the forecast changes; alerts by
  web push and SMS adapter; works offline on the phone with the last forecast.
### 5. Records and insights
- Yield records, costs and income per plot; season comparison charts; local language labels (English, Hindi, Telugu).
## Definition of done
- `node --test` passes; `node server.mjs --port 4706` serves the app; an end-to-end test creates a farm with two plots,
  loads a fake 14-day forecast, gets a harvest window, an irrigation plan and a rain alert, and records a yield.
