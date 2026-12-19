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
- **Station status control (maintenance only)** — Available / Charging / Faulty / Offline. Only the maintenance team changes a station's state (from the maintenance console at `/maintenance`); changes update map pins, the station list and the agent's answers.
- **Zia Agent assistant** — ranks stations by distance and connector (CCS2, Type 2, CHAdeMO, Tesla Supercharger); understands connector and district names in plain text.
- **Driver reports** — 👍 Worked / 👎 Broken. Ten broken reports automatically flip an Available/Charging station to Faulty and open a repair ticket.
- **Accounts & OTP verification** — signup/login pages with bcrypt passwords, a `role` field (`user` default) and a 6-digit email OTP verification step.
- **Automatic repair tickets** — Faulty / Offline stations create tickets. The maintenance console manages them (Start repair / Mark resolved / Reopen); the customer page shows tickets read-only.
- **Maintenance console** — dedicated staff page at `/maintenance`: repair tickets, broken-report list and station state control.
- **Responsive UI** — verified for phones (360 / 390 px), iPad (768 / 1024 px) and desktop (1440 px).

| Map with live GPS | Zia Agent chat |
| --- | --- |
| ![Map](screenshots/ev-station-map.png) | ![Agent](screenshots/ev-station-agent.png) |

![Maintenance console](screenshots/maintenance-console.png)

## How it works

1. Open the home page (`/`) and click **Open Live Map & GPS** → `/ev-stations`.
2. Click **Enable Live GPS** — the browser asks for location permission; `getCurrentPosition()` returns the first fix and `watchPosition()` starts sending live updates.
3. Pick a connector / district. Stations sort by real distance from your position and the map shows your dot with an accuracy circle.
4. Ask the Zia Agent (or use a quick chip): *"Nearest CCS2 charger"*, *"Show faulty stations"*, *"Any Tesla Supercharger nearby?"*.
5. Send driver feedback — report a charger as worked or broken. Ten broken reports flag the station as Faulty and open a repair ticket.
6. Maintenance staff open **Maintenance** (`/maintenance`) to work repair tickets (Open → In Progress → Resolved), review the broken-report list and set station states. Only this page can change a station's state.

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

## Maintenance console (`/maintenance`)

- **Repair tickets** — filter All / Open / In Progress / Resolved; actions: Start repair, Mark resolved, Reopen.
- **Broken report list** — recent driver "broken" reports with each station's count out of 10.
- **Station state control** — change any station's state; setting Faulty or Offline creates a repair ticket automatically.
- **Shared demo data** — the customer page (read-only tickets, feedback buttons) and this console share state via `lib/evStore.ts` + `localStorage` (key `ziacharger-demo-v1`). "Reset demo data" restores the initial state.
- **Demo note** — the maintenance console is not yet role-gated in this MVP (anyone with the URL can open `/maintenance`); the `maintenance` role exists in the auth store for future gating.

## Authentication (`/signup`, `/login`)

- **Signup** creates the account in an unverified state → shows a **6-digit OTP** step → account goes live only after OTP verification.
- **OTP rules**: stored as a bcrypt hash, **10-minute expiry**, max **5** wrong attempts, **Resend code** generates a fresh OTP (new expiry/attempts).
- **Demo mode OTP**: no email provider is connected yet, so the code is shown on-screen in an amber "Demo mode" box with a countdown. Real inbox delivery needs an SMTP/Resend-style provider + server route.
- **Login**: bcrypt password check; if the email is not verified it switches to the OTP form automatically.
- **Passwords**: stored only as bcrypt hashes (`bcryptjs`, 10 rounds) — no salt field, no plaintext.
- **Roles**: `user` (default for every signup) and `maintenance` (reserved for the maintenance team — not assignable from signup yet).
- **Storage**: demo localStorage (`ziacharger-users-v1`, `ziacharger-session-v1`) — browser-only demo auth, not production security.
- Screenshots: `screenshots/auth-login.png`, `screenshots/auth-signup.png`, `screenshots/auth-verify-otp.png`.

## Tech stack

- **Next.js 16** (App Router, Turbopack)
- **React 19** + **TypeScript 5.9** (strict)
- **Tailwind CSS 4**
- **Leaflet 1.9** + Esri World Street Map tiles
- **bcryptjs** (password hashing in the demo auth store)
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
| `node scripts/test-maintenance-flow.mjs` | E2E: 10 broken reports → Faulty + ticket, maintenance ticket/state actions, persistence |
| `node scripts/test-auth-pages.mjs` | E2E: signup → OTP verification → login/logout, bcrypt + role storage checks |

## Project structure

```text
ev_charger_station/
├── api/
│   └── gpstracker.js          # GPS helper (permission, fix, watch, 5 s polling)
├── app/
│   ├── page.tsx               # Home / intro page
│   ├── ev-stations/page.tsx   # Customer page: live map, stations, Zia Agent, read-only tickets
│   ├── maintenance/page.tsx   # Maintenance: repair tickets, broken list, station states
│   ├── login/page.tsx         # Login (+ OTP step for unverified accounts)
│   ├── signup/page.tsx        # Signup + OTP email verification
│   ├── layout.tsx
│   ├── globals.css            # Tailwind + Leaflet/marker styles
│   └── icon.svg
├── components/
│   ├── AuthNav.tsx            # Log in / Sign up / user chip + Log out
│   └── VerifyOtpForm.tsx      # 6-digit OTP input, demo code, countdown, resend
├── lib/
│   ├── evStore.ts             # Shared demo store: stations, tickets, reports, 10-report threshold
│   └── authStore.ts           # bcrypt users, roles, OTP hashing/expiry, session
├── docs/                      # Flow diagrams (HTML source + PNG)
├── scripts/                   # Screenshot, responsive audit, permission test
├── screenshots/               # App screenshots & device previews
├── package.json               # Next, React, Leaflet, Playwright
├── postcss.config.mjs         # Tailwind v4 PostCSS
├── tsconfig.json
└── LICENSE                    # MIT
```

## Demo data note

Station data in this demo is **simulated** (7 stations with mixed statuses, coordinates around Singapore). Changes are stored in the browser (`localStorage`, shared between the customer page and maintenance console) — there is no backend yet. The design is built to connect to real chargers through OCPP or public APIs later.

## Roadmap ideas

- Real charger / OCPP integration and operator accounts
- Server-side persistence for stations, reports and tickets
- Real email OTP delivery (SMTP/Resend) + server-side auth
- Role-gated maintenance console (maintenance role vs user role)
- `PermissionStatus.onchange` listener alongside the 5 s poll
- Standalone TypeScript source for the GPS helper (currently JSDoc-typed JS)

## License

MIT — see [LICENSE](LICENSE). © 2026 Jesteen.
