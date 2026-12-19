# ziacharger — EV Charger Station

**Find a charging station that actually works — before you drive there.**

An EV charging station finder with a live map, browser GPS tracking and a Zia Agent assistant that recommends the nearest working charger, reroutes when a station fails, and raises repair tickets for operators.

Built by **Jesteen** for the Zoho Developer Community Hackathon 2026.

![ziacharger home page](screenshots/ev-station-home.png)

## Why this project

EV drivers waste time and battery driving to chargers that are broken, offline or occupied. Most apps only show where chargers are — not whether they work right now.

ziacharger shows **live station status**, tracks your real position with browser GPS, and lets the **Zia Agent** pick the closest working charger that matches your connector.

## Features

- **Live GPS with real permission handling** — browser Geolocation via `api/gpstracker.js`: permission state read, prompt on first fix, continuous watch, 5-second permission polling and automatic `clearWatch` + UI reset when permission is revoked.
- **Interactive map** — Leaflet map with Esri street tiles, colour-coded station pins, popups, auto-fit bounds, "My location" recenter, driver dot + accuracy circle.
- **Station status control** — Available / Charging / Faulty / Offline. Changes immediately update map pins, the station list and the agent's answers.
- **Zia Agent assistant** — ranks stations by distance and connector (CCS2, Type 2, CHAdeMO, Tesla Supercharger); understands connector and district names in plain text.
- **Driver reports** — 👍 Worked / 👎 Broken; three negative reports automatically flip an Available station to Faulty.
- **Automatic repair tickets** — Faulty / Offline stations create tickets (Zoho Desk & Cliq flow demo) that can be started and marked resolved.
- **Responsive UI** — verified for phones (360 / 390 px), iPad (768 / 1024 px) and desktop (1440 px).

| Map with live GPS | Zia Agent chat |
| --- | --- |
| ![Map](screenshots/ev-station-map.png) | ![Agent](screenshots/ev-station-agent.png) |

## How it works

1. Open the home page (`/`) and click **Open Live Map & GPS** → `/ev-stations`.
2. Click **Enable Live GPS** — the browser asks for location permission; `getCurrentPosition()` returns the first fix and `watchPosition()` starts sending live updates.
3. Pick a connector / district. Stations sort by real distance from your position and the map shows your dot with an accuracy circle.
4. Ask the Zia Agent (or use a quick chip): *"Nearest CCS2 charger"*, *"Show faulty stations"*, *"Any Tesla Supercharger nearby?"*.
5. Change a station's state or send driver feedback — faulty stations create tickets and the agent reroutes you to the next working charger.

## GPS module (`api/gpstracker.js`)

A single ES-module JS file with JSDoc types (`GpsPosition`, `GpsPermissionState`, `GpsPositionOptions`, `GpsError`) — no separate `.d.ts` needed; the TypeScript page consumes those types directly.

| Function | What it does |
| --- | --- |
| `isGeolocationSupported()` | Window / navigator / `geolocation` guards (SSR-safe) |
| `getGpsPermissionState()` | Reads `navigator.permissions.query({ name: "geolocation" })` → `granted`, `prompt`, `denied`, `unsupported`, `unknown` (never prompts) |
| `getCurrentPosition(options)` | Promise for one fix; triggers the browser prompt on first use |
| `watchPosition(onUpdate, onError, options)` | Starts tracking, returns `watchId`; re-checks permission every 5 s. If denied → clears timer + `navigator.geolocation.clearWatch(watchId)` → `onError(GpsError { code: 1 })` |
| `clearWatch(watchId)` | Stops the browser watch and its permission timer via the `activeWatches` registry |
| `startGpsTracking(onUpdate, onError, options)` | Orchestrates: support check → permission read → first fix → watch → returns `{ first, watchId }` |

**Data stays in the browser** — coordinates are only kept in React state (`driverLat`, `driverLng`, `accuracy`); nothing is uploaded. Geolocation requires `localhost` or HTTPS.

Flow diagrams:

- `docs/gps-flow.png` — permission → first fix → watch → 5 s poll → auto stop
- `docs/handle-gps-toggle-flow.png` — what `handleGpsToggle()` does with the returned values and errors

## Tech stack

- **Next.js 16** (App Router, Turbopack)
- **React 19** + **TypeScript 5.9** (strict)
- **Tailwind CSS 4**
- **Leaflet 1.9** + Esri World Street Map tiles
- **Browser Geolocation & Permissions APIs**
- **Playwright** for browser verification/screenshots

## Getting started

Requirements: Node.js 20.9+ and npm.

```bash
npm install
npm run dev          # http://localhost:3000
```

Production:

```bash
npm run build
npm start -- -p 3010   # http://localhost:3010
```

> Open the site on `localhost` or HTTPS — browsers block geolocation on plain HTTP.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start development server |
| `npm run build` | Production build + TypeScript check |
| `npm start` | Start production server |
| `npm run screenshots` | Playwright screenshots of home + map + agent (`scripts/screenshot.mjs`) |
| `node scripts/responsive-audit.mjs` | Overflow / console-error audit on phone, iPad and desktop viewports |
| `node scripts/test-permission-revoke.mjs` | Simulates revoking location mid-watch → checks auto stop + UI reset |

## Project structure

```text
ev_charger_station/
├── api/
│   └── gpstracker.js          # GPS helper (permission, fix, watch, 5 s polling)
├── app/
│   ├── page.tsx               # Home / intro page
│   ├── ev-stations/page.tsx   # Live map, stations, Zia Agent, tickets
│   ├── layout.tsx
│   ├── globals.css            # Tailwind + Leaflet/marker styles
│   └── icon.svg
├── docs/                      # Flow diagrams (HTML source + PNG)
├── scripts/                   # Screenshot, responsive audit, permission test
├── screenshots/               # App screenshots & device previews
├── package.json               # Next, React, Leaflet, Playwright
├── postcss.config.mjs         # Tailwind v4 PostCSS
├── tsconfig.json
└── LICENSE                    # MIT
```

## Demo data note

Station data in this demo is **simulated** (7 stations with mixed statuses, coordinates around Singapore). The design is built to connect to real chargers through OCPP or public APIs later.

## Roadmap ideas

- Real charger / OCPP integration and operator accounts
- Server-side persistence for stations, reports and tickets
- `PermissionStatus.onchange` listener alongside the 5 s poll
- Standalone TypeScript source for the GPS helper (currently JSDoc-typed JS)

## License

MIT — see [LICENSE](LICENSE). © 2026 Jesteen.
