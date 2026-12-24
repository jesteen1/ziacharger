# ziacharger — EV Charger Station

**Find a charging station that actually works — before you drive there.**

An EV charging station finder with a live map, browser GPS tracking and a Zia Agent assistant that recommends the nearest working charger, reroutes when a station fails, and raises repair tickets for operators.

Built by **Jesteen** for the Zoho Developer Community Hackathon 2026.

![ziacharger home page](screenshots/ev-station-home.png)

## Why this project

EV drivers waste time and battery driving to chargers that are broken, offline or occupied. Most apps only show where chargers are — not whether they work right now.

ziacharger shows **live station status**, tracks your real position with browser GPS, and lets the **Zia Agent** pick the closest working charger that matches your connector.

## Features

- **Live GPS with real permission handling** — browser Geolocation via `app/api/gpstracker.js`: permission state read, prompt on first fix, continuous watch, 5-second permission polling and automatic `clearWatch` + UI reset when permission is revoked.
- **Interactive map** — Leaflet map with Esri street tiles, colour-coded station pins, popups, auto-fit bounds, "My location" recenter, driver dot + accuracy circle.
- **Station status control (maintenance only)** — Available / Charging / Faulty / Offline. Only the maintenance team changes a station's state (from the maintenance console at `/maintenance`); changes update map pins, the station list and the agent's answers.
- **Zia Agent assistant** — ranks stations by distance and connector (CCS2, Type 2, CHAdeMO, Tesla Supercharger); understands connector and district names in plain text.
- **Driver reports (logged-in, 50 m GPS check, one per day)** — 👍 Worked / 👎 Broken. One report per user per station per India calendar day. A broken report counts only when the user's live GPS is within **50 m** of the charger; otherwise the banner asks to raise the ticket near the charging station and shows the measured distance. Ten counted broken reports flip an Available/Charging station to Faulty and open a repair ticket raised by the **last reporter**; the ticket-raised banner thanks the reporter, suggests another working charger, and says it will be fixed within 3 hours.
- **All-India demo coverage** — **763 districts** across 36 states/UTs, **2 chargers per district = 1,526 stations**. Each charger sits 36–74 m from a mapped hotel anchor (the hotel is never stored or highlighted in the UI). District filter grouped by state; list paged; prices in ₹.
- **India-only service** — if the live GPS position is outside India, the customer portal hides all station data and shows **"Sorry, our service is not available outside India."** Simulated default position is New Delhi.
- **Accounts & email OTP** — signup/login pages with bcrypt passwords and a 6-digit OTP sent by email (never shown on screen). Login is required to use the customer app; roles: `user` (default) and `maintenance`.
- **Ticket ownership** — customers see only tickets they raised (**My Raised Tickets**) with live status and a thank-you once closed. Hovering any ticket shows `Raised by: Customer/Staff — name`.
- **Maintenance console (role-gated)** — `/maintenance` requires a logged-in `maintenance` account: all repair tickets, broken-report list, station state control, GPS-required ticket closure and a closure log. Closing saves the staff name, email, time and live GPS location, sets the station back to Available, and sends a thank-you email to the customer who raised it.
- **Maintenance signup gate** — separate `/maintenance/signup` page: the admin password is verified on the server against env `MAINTENANCE_PASS` before a `maintenance` account can be created.
- **Responsive UI** — verified for phones (360 / 390 px), iPad (768 / 1024 px) and desktop (1440 px).

| Map with live GPS | Zia Agent chat |
| --- | --- |
| ![Map](screenshots/ev-station-map.png) | ![Agent](screenshots/ev-station-agent.png) |

![Maintenance console](screenshots/maintenance-console.png)

Two-pane demo video (customer + maintenance): `screenshots/demo/ev-station-two-tabs.mp4` (87 s, 1920×1080, India dataset).

## How it works

1. Create an account at `/signup` (OTP sent by email) and log in — the customer app (`/ev-stations`) requires login. Maintenance staff create their account at `/maintenance/signup` after the admin-password check.
2. Click **Enable Live GPS** — the browser asks for location permission; `getCurrentPosition()` returns the first fix and `watchPosition()` starts sending live updates.
3. Pick a connector / district (grouped by state/UT) or search in the maintenance console. Stations sort by real distance from your position; the map covers India and shows your dot with an accuracy circle.
4. Ask the Zia Agent (or use a quick chip): *"Nearest CCS2 charger"*, *"Show faulty stations"*, *"Any Tesla Supercharger nearby?"*.
5. Send driver feedback — 👍 Worked or 👎 Broken. Broken needs a live GPS fix **within 50 m** of the charger to count; the 10th counted broken report flags the station as Faulty and opens a ticket in the last reporter's name.
6. Maintenance staff open **Maintenance** (`/maintenance`) to work tickets: Start repair → **Close ticket** (live GPS required; saves their name, email, time and location), review the closure log and broken reports, and set station states. Only this page can change a station's state.

## GPS module (`app/api/gpstracker.js`)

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

- **Role-gated** — only a logged-in user with role `maintenance` sees the console. Guests get "Maintenance login required"; normal users get "Maintenance team access only" (no ticket list rendered).
- **Repair tickets** — filter All / Open / In Progress / Resolved. Hovering (or the small line on) a card shows `Raised by: Customer — name`, `Raised by: Staff — name`, or `Raised by: Demo data`.
- **Close ticket** — only a maintenance user can close. A live GPS fix is required first: if location is blocked/denied, an alert tells them to allow location and the ticket stays open. On success the ticket becomes `Resolved` with `closedByName`, `closedByEmail`, `closedAt`, `closeLat/closeLng/closeAccuracy`, and the station is automatically set back to **Available** (unless another unresolved ticket exists for that station). Reopen clears the closure audit.
- **Closure log** — section listing closed tickets with who closed it, their email, time and GPS location (Google Maps link) + thank-you email status.
- **Broken report list** — recent "broken" reports with reporter name and distance from the charger.
- **Station state control** — change any station's state; setting Faulty or Offline creates a repair ticket attributed to the logged-in staff member (`raiserType: "staff"`).
- **Shared data** — customer page and console share `app/api/evStore.ts` state — MongoDB when `MONGODB_URL` is set/reachable, otherwise `localStorage` (`ziacharger-demo-v1`). "Reset demo data" restores the initial state.

## Ticket lifecycle, GPS rules & customer view

- **Login required (role `user` only)** — `/ev-stations` renders a login gate for guests and a wrong-role error for maintenance accounts (no data shown, link to the Maintenance Console); every report is tied to the logged-in user's name/email.
- **50 m rule** — `REPORT_RADIUS_M = 50` in `app/api/evStore.ts`. A Broken report calls `getCurrentPosition()` and is only accepted when the reporter is within 50 m of the station's coordinates; otherwise it is rejected with the measured distance (e.g. "about 200 m away").
- **Threshold & ownership** — `BROKEN_REPORT_THRESHOLD = 10`. When the 10th counted broken report arrives on an Available/Charging station, it flips to Faulty and creates a Driver Report ticket with `raiserType: "customer"`, `raiserName`, `raiserEmail` = the last reporter.
- **Customer view** — the right column shows **My Raised Tickets (N)** filtered to the logged-in user's email; other users' tickets and staff tickets are hidden. A resolved own ticket shows "🙌 Thank you! Your report helped us fix this charger". The browser title attribute holds the raiser label (hover tooltip).
- **Auto-Available on close** — `closeTicket()` sets the station's status back to `Available` (and `lastUpdated`), but only when no other unresolved ticket remains for that station. Works for both customer-raised and staff-raised tickets. Manual state changes (Offline etc.) remain maintenance-only.
- **Thank-you after close** — when maintenance closes a customer-raised ticket, the customer sees the thank-you in-app and the console automatically calls `POST /api/notify`, which emails a thank-you via the shared Nodemailer helper (`app/api/mailer.ts`) and marks `thankYouSent`. If the email fails the closure still succeeds (in-app thank-you remains).

## Authentication (`/signup`, `/login`, `/maintenance/signup`)

- **Signup** (`/signup`) creates the account in an unverified state → **6-digit OTP** step → account goes live only after OTP verification. Every normal signup gets role `user`.
- **OTP rules**: stored as a bcrypt hash, **10-minute expiry**, max **5** wrong attempts, **Resend code** generates a fresh OTP (new expiry/attempts). The OTP hash is **deleted after 10 minutes** — user must tap Resend. The plain OTP is never returned to the UI or shown on screen.
- **Real-email check**: fake/test/disposable domains (`.test`, `.local`, `.example`, `example.com`, `mailinator`, `yopmail`, `tempmail`, `guerrillamail`, `10minutemail` etc.) are rejected with “Please use a real email address — fake, test or temporary email IDs are not allowed.”
- **Pending signup expiry (2 hours)**: signup creates a pending user with `verificationExpiresAt = signup + 2h`. If not OTP-verified in 2 hours the pending record is auto-deleted; login/resend shows one common message: **“This email is not registered in our network. Please sign up first.”** (never-signed-up emails get the same message). No OTP is sent after expiry; the email can sign up again with a new 2-hour window.
- **Unverified login inside 2h**: correct password → fresh OTP auto-sent (10-minute expiry) + OTP screen; no session, map/station/ticket data locked until verified. Applies to customer + maintenance accounts.
- **OTP screen note**: “Verify to enter” — map, stations and ticket data stay locked until verified; unverified signups expire after 2 hours; each OTP valid for 10 minutes.
- **Email-only OTP** — with MongoDB connected, `POST /api/auth` generates + hashes the OTP server-side and emails it through the shared Nodemailer helper; in localStorage fallback mode `signUp`/`resendOtp` use `POST /api/otp/send`. The form only says "Check your inbox" with a countdown. If sending fails (not configured / SMTP error) it shows "Email not sent — tap Resend code" and never reveals a code.
- **Maintenance signup** (`/maintenance/signup`) — Step 1 asks for the maintenance access password, verified on the server by `POST /api/auth/maintenance` against env `MAINTENANCE_PASS` (timing-safe compare, rate-limited 5 attempts / 10 min / IP). Only after `{ok:true}` does Step 2 (name/email/password + email OTP) appear; the account is created with role `maintenance` and lands on `/maintenance`. Maintenance accounts cannot open the customer portal (`/ev-stations` shows a wrong-role error with no data). Wrong password → error, no account.
- **Login** (`/login`): bcrypt password check; unverified emails switch to the OTP form (re-sends a fresh code); maintenance users are redirected to `/maintenance`, users to `/ev-stations`.
- **Access control (demo, client-side)** — `/ev-stations` requires a logged-in **`user`** account. A `maintenance` account opening it gets a **"Wrong role — maintenance account"** screen with no map, station or ticket data and a link to `/maintenance`. `/maintenance` requires role `maintenance` (guests and normal users are blocked). API routes remain demo-level (no server session), see caveats.
- **Passwords**: stored only as bcrypt hashes (`bcryptjs`, 10 rounds) — no salt field, no plaintext. Signup (customer + maintenance) uses shared `app/api/passwordRules.ts`: **at least 8 characters + at least 1 special character** (symbol such as `! @ # $ %`; uppercase is not required). Strength meter (`PasswordStrengthMeter`): **Weak** (33%, red, blocked) = missing rule; **Medium** (66%, sky blue) = valid 8+ chars + special character; **Strong** (100%, emerald green) = valid + at least one capital letter **and** one number.
- **Roles**: `user` (default) and `maintenance` (created only through the gated `/maintenance/signup` flow).
- **Storage**: MongoDB `users` collection (`User` model: server-side bcrypt password/OTP hashes, `verificationExpiresAt`, OTP attempts) is primary via `app/api/auth/route.ts` + `app/api/authServer.ts`. The browser session stays in localStorage (`ziacharger-session-v1`); if MongoDB is unavailable the old browser localStorage account flow (`ziacharger-users-v1`) is used as fallback. The login page shows an **Auth state** badge (MongoDB backend / localStorage fallback).
- Screenshots: `screenshots/auth-login.png`, `screenshots/auth-signup.png`, `screenshots/auth-verify-otp.png`, `screenshots/maintenance-gate.png`, `screenshots/maintenance-signup-step2.png`, `screenshots/ticket-lifecycle-my-raised.png`, `screenshots/ticket-lifecycle-closure-log.png`, `screenshots/customer-portal-wrong-role.png`.

## Tech stack

- **Next.js 16** (App Router, Turbopack)
- **React 19** + **TypeScript 5.9** (strict)
- **Tailwind CSS 4**
- **Leaflet 1.9** + Esri World Street Map tiles
- **bcryptjs** (password hashing — server auth + localStorage fallback)
- **Mongoose 9 / MongoDB (optional)** — models in `app/models/` + `/api/db` and `/api/auth` routes; automatic localStorage fallback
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
| `node scripts/test-auth-pages.mjs` | E2E: signup → email OTP → login/logout, bcrypt + role storage; OTP never shown on screen (mail request intercepted for the code). Fallback-mode test — run against a server with `MONGODB_URL=''`; DB mode is covered by `test-auth-db.mjs` |
| `node scripts/test-maintenance-signup.mjs` | Admin-password gate (wrong rejected / right unlocks), maintenance signup → role `maintenance`, normal user blocked, logged-out gates. Fallback-mode test (run with `MONGODB_URL=''`) |
| `node scripts/test-ticket-lifecycle.mjs` | E2E: 50 m GPS rule with distance prompt, one report/user/station/day limit, 10 reports → Faulty + ticket by last reporter + thank-you/3-hour message, My Raised Tickets filtering, hover labels, GPS-blocked close rejected, close audit + closure log, thank-you email + in-app thank-you, staff ticket attribution |
| `node scripts/test-india-geo.mjs` | E2E: India dataset (763 districts → 1,526 stations, 2 per district, district filter grouped by state, paging) + inside-India variants (Delhi, Port Blair, Mumbai) + outside-India block (Colombo, Singapore) |
| `node scripts/test-otp-emailed-ui.mjs` | Mocked email-success UI check: "Check your inbox", no demo code, verify + redirect. Fallback mode |
| `node scripts/test-otp-email.mjs` | Real Gmail E2E (needs SMTP egress): signup sends email, waits for `/tmp/zia-otp-code.txt` with the code, verifies. Fallback mode |
| `node scripts/test-otp-mail-e2e.mjs` | Hybrid inbox test (fallback mode): app OTP captured, emailed via the Gmail connection, code extracted from the real inbox, then entered in the signup UI |
| `node scripts/test-email-verification-rules.mjs` | E2E: fake domains blocked, 2h pending window, 10m OTP deleted → resend, verify keeps user, unverified login auto-OTP, expired/never-signed-up common message, re-signup. Fallback mode |
| `node scripts/smtp-capture.mjs` | Test-only local SMTP capture (127.0.0.1:2526 → `/tmp/zia-smtp-capture.jsonl`) used with `SMTP_HOST=127.0.0.1 SMTP_PORT=2526 SMTP_SECURE=false SMTP_AUTH=off` so DB-mode OTP mail can be read in this sandbox |
| `MONGODB_DB=ziacharger_auth_test SMTP_CAPTURE_FILE=/tmp/zia-smtp-capture.jsonl node --env-file=.env scripts/test-auth-db.mjs` | MongoDB auth E2E: fake domains, pending 2h doc + fields, authenticated site lock, 10m OTP deletion, resend, verified doc cleanup, unverified login auto-OTP, expired user deletion + common message, re-signup, fresh-browser DB login, login-page state badge |
| `OTP_TEST_NAME=Harry node scripts/test-db-account.mjs` | Real DB account flow: signup → server-generated OTP captured → deliver code to Gmail inbox → enter code from Gmail → verify; writes `screenshots/db-account-verified.png` |
| `BASE_URL=... node scripts/demo-two-tabs.mjs` | Records the two-pane demo video (left: customer, right: maintenance; needs a MongoDB-backed server) → `screenshots/demo/ev-station-two-tabs.mp4` |

## Project structure

```text
ev_charger_station/
├── db.js                      # Server-only Mongoose connect() + verifyMongoConnection() ping (MONGODB_URL)
├── app/
│   ├── models/
│   │   ├── Station.ts         # stations — charger records
│   │   ├── Ticket.ts          # tickets — repair tickets
│   │   ├── DriverReport.ts    # driverreports — worked/broken driver reports
│   │   ├── User.ts            # users — person/account (bcrypt hash, role, OTP fields)
│   │   └── index.ts           # re-exports all models
│   ├── api/
│   │   ├── db/route.ts        # GET/PUT /api/db → await connect() + Mongoose models
│   │   ├── indiaDistricts.ts  # 763 India districts (2 chargers each; hotel anchor coords, hotel hidden)
│   │   ├── indiaGeo.ts        # India boundary polygon + isInIndia(lat,lng)
│   │   ├── otp/send/route.ts  # POST /api/otp/send → Gmail SMTP OTP email (Nodemailer)
│   │   ├── auth/route.ts      # POST /api/auth (signup/login/verify/resend → MongoDB; GET backend state)
│   │   ├── authServer.ts      # Server-side MongoDB auth rules (bcrypt, OTP hash/mail, 2h/10m expiry)
│   │   ├── auth/maintenance/route.ts  # POST /api/auth/maintenance → env MAINTENANCE_PASS check
│   │   ├── notify/route.ts    # POST /api/notify → thank-you email after a ticket is closed
│   │   ├── mailer.ts          # Shared server Nodemailer Gmail transport + sendMail() (CID attachments)
│   │   ├── emailTemplates.ts  # Branded dark-emerald OTP + thank-you email templates
│   │   ├── emailLogo.ts       # Embedded ziacharger logo PNG (base64) for email CID
│   │   ├── authStore.ts       # DB-first auth client wrapper + localStorage fallback + session
│   │   ├── evStore.ts         # Stations, tickets, reports — MongoDB if connected, else localStorage
│   │   └── gpstracker.js      # GPS helper (permission, fix, watch, 5s polling)
│   ├── components/
│   │   ├── AuthNav.tsx        # Log in / Sign up / user chip + Log out
│   │   └── VerifyOtpForm.tsx  # Branded OTP screen: logo/step header, 6-digit input, inbox notice, countdown, resend
│   ├── page.tsx               # Home / intro page
│   ├── ev-stations/page.tsx   # Customer page: live map, stations, Zia Agent, read-only tickets
│   ├── maintenance/page.tsx   # Maintenance: role gate, tickets (GPS close), closure log, station states
│   ├── maintenance/signup/page.tsx  # Gate admin password → staff account signup + OTP
│   ├── login/page.tsx         # Login (+ OTP step for unverified accounts)
│   ├── signup/page.tsx        # Signup + email OTP verification (role user)
│   ├── layout.tsx
│   ├── globals.css            # Tailwind + Leaflet/marker styles
│   └── icon.svg
├── .env.example               # MONGODB_URL / MONGODB_DB / Gmail OTP sample
├── docs/                      # Flow diagrams (HTML source + PNG)
├── scripts/                   # Screenshot, responsive audit, permission test
├── screenshots/               # App screenshots & device previews
├── package.json               # Next, React, Leaflet, Mongoose, Nodemailer, Playwright
├── postcss.config.mjs         # Tailwind v4 PostCSS
├── tsconfig.json
└── LICENSE                    # MIT
```

## Demo data note

Station data is a **simulated all-India demo**: **763 districts × 2 chargers = 1,526 stations** across 36 states/UTs (`app/api/indiaDistricts.ts`). District rows come from GeoNames (ADM2); each charger is placed **36–74 m from a mapped OSM hotel anchor** — the hotel is never stored or shown. Old non-India data is ignored and re-seeded with this dataset. Changes are stored in `app/api/evStore.ts` — **MongoDB when `MONGODB_URL` is set and reachable, otherwise browser `localStorage`** (shared between customer page and maintenance console). Auth users/OTP are stored in MongoDB `users` when available, with browser `localStorage` as fallback. The design is built to connect to real chargers through OCPP or public APIs later.

## MongoDB backend (Mongoose models) + localStorage fallback

- Copy `.env.example` → `.env` (git-ignored) or `.env.local`; set `MONGODB_URL` and optional `MONGODB_DB` (default `ziacharger`).
- **Connection** — root `db.js` (server-only) exports `connect()`, `verifyMongoConnection()`, `isMongoConfigured()`, `resetMongoConnection()`. `connect()` calls `await mongoose.connect(MONGODB_URL, { dbName })` once (cached); routes call `await connect()` and then Mongoose model methods.
- **Models** (`app/models/`):
  - `Station` → `stations` — stationId, name, district, state, address, lat/lng, connector, powerKw, pricePerKwh, status, lastUpdated, reportsCount
  - `Ticket` → `tickets` — ticketId, stationId, stationName, issue, source, status, time + raiser (`raiserType`, `raiserName`, `raiserEmail`, `raisedAt`) + closure audit (`closedByName`, `closedByEmail`, `closedAt`, `closeLat`, `closeLng`, `closeAccuracy`, `thankYouSent`)
  - `DriverReport` → `driverreports` — reportId, stationId, stationName, worked, time + reporter (`reporterName`, `reporterEmail`) + location (`lat`, `lng`, `accuracy`, `distanceMeters`, `counted`)
  - `District` → `districts` — district, state, lat (-90..90), lng (-180..180); seeded directly from `INDIA_DISTRICTS` (763 districts / 36 states), no unique index (duplicate state/district rows allowed)
  - `User` → `users` — person/account: name, email (unique), role (`user` | `maintenance`), emailVerified, verificationExpiresAt (pending signup 2h window), passwordHash (bcrypt, `select:false`), otpHash/otpExpiresAt/otpAttempts (OTP 10-minute window)
- `app/api/db/route.ts`: GET/PUT `/api/db` calls `await connect()`; reads with `Station.find()`, `Ticket.find()`, `DriverReport.find()`; writes with `Station.bulkWrite()`, `Ticket.bulkWrite()`, `DriverReport.bulkWrite()` (upserts) + `deleteMany`. Responses keep the same `{ stations, tickets, reports }` shape (custom ids mapped as `id`).
- First GET on an empty database returns `value: null` → `evStore` PUT seeds the models from the demo state.
- **Fallback:** if `MONGODB_URL` is missing, connection/ping fails, or a read/write fails → route replies `backend: "local"` and `app/api/evStore.ts` uses its `localStorage` logic (`ziacharger-demo-v1`). localStorage is always kept as a mirror; the client stops retrying remote for that page session after a failure.
- **Auth in MongoDB (`app/api/auth/route.ts` → `app/api/authServer.ts`)** — `POST /api/auth` with `action: signup | login | verify | resend` handles accounts in the `users` collection (server bcrypt, OTP generation/mail, 2h pending pruning, 10m OTP deletion, attempt limits). Business errors return `{ok:false, backend:"mongodb", error}`; if MongoDB is missing/unreachable it replies `{ok:false, backend:"local"}` so `app/api/authStore.ts` runs the localStorage fallback. `GET /api/auth` returns the current auth backend for the login-page state badge. Server terminal logs: `[ziacharger] State: MongoDB backend (Atlas) — read ok` and `[ziacharger] Auth state: MongoDB backend — signup ok` (or `localStorage fallback ...`).
- Demo caveat: `/api/db` has no auth/authorization yet — don't expose it publicly with a production DB.

## Email delivery (OTP + thank-you) — Gmail SMTP

- OTP codes are **never displayed** anywhere in the UI. Verification is email-only.
- `POST /api/otp/send` (`app/api/otp/send/route.ts`, Node runtime) validates the JSON body (`email`, 6-digit `otp`, optional `name`), rate-limits to **5 requests per email per 10 minutes** (in-memory, best effort), and sends the code through **Nodemailer** using Gmail SMTP (`smtp.gmail.com:465`, secure) via the shared helper `app/api/mailer.ts`. Emails use the branded dark-emerald ziacharger template (`app/api/emailTemplates.ts`): embedded logo (CID attachment from `app/api/emailLogo.ts`), big code block, expiry + security notes and an app feature strip; thank-you emails use the same design. Previews: `screenshots/otp-email-preview.png`, `screenshots/thankyou-email-preview.png`.
- Env keys (in `.env`, git-ignored): `GMAIL_USER` and `GMAIL_APP_PASSWORD` (16-character Google App Password — spaces stripped, stored only in `.env`).
- Response: `{ sent: true }` on success, `{ sent: false, error }` on validation/config/rate-limit/SMTP failure. The form shows "Check your inbox" (green, countdown) only when `emailed === true`; otherwise "Email not sent — tap Resend code" (amber) and no code.
- `POST /api/notify` (`app/api/notify/route.ts`): after a maintenance user closes a customer-raised ticket the console calls it with `{ type: "ticket-closed", to, name, stationName, ticketId }`; it sends the automatic thank-you email through the same mailer and the ticket is marked `thankYouSent`. Failures don't block closing.
- `POST /api/auth` (MongoDB mode) sends OTP mail server-side using the same branded template; `POST /api/otp/send` remains for localStorage fallback mode.
- Optional local SMTP relay for tests: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_AUTH=off` override the Gmail transport in `mailer.ts` (used by `scripts/smtp-capture.mjs`).
- Admin gate: `POST /api/auth/maintenance` compares the submitted password with env `MAINTENANCE_PASS` (SHA-256 + `timingSafeEqual`, rate limit 5 attempts / 10 min / IP) and returns only `{ok:true|false}`. `.env` holds the generated 32-char value — never commit `.env`, never put it in memory/docs.
- SMTP caveat: this sandbox blocks outbound SMTP (25/465/587 → ECONNREFUSED; HTTPS works), so real OTP/thank-you emails cannot be delivered from the app here. DB-mode tests run the app with `SMTP_HOST=127.0.0.1 SMTP_PORT=2526 SMTP_AUTH=off` against `scripts/smtp-capture.mjs` to read the OTP from captured mail; on an SMTP-capable network the same code sends real mail. Local fallback tests intercept `/api/otp/send` and `/api/notify`.

## Roadmap ideas

- Real charger / OCPP integration and operator accounts
- Protect `/api/db`, `/api/auth`, `/api/otp/send`, `/api/notify` and `/api/auth/maintenance` with real server sessions/ownership
- Replace the localStorage session with a signed HttpOnly cookie session (accounts + OTP are now in MongoDB; the browser session and page gates are still client-side)
- Lock down maintenance signup so the role is bound to a short-lived server token from the admin gate
- HTTPS email provider option when SMTP egress is blocked
- Marker clustering / virtualization if the 1,526-pin India map feels heavy on low-end phones
- Follow-up: verify every district's hotel anchor is inside its district (a few remote districts fall back to the nearest mapped hotel)
- `PermissionStatus.onchange` listener alongside the 5 s poll
- Standalone TypeScript source for the GPS helper (currently JSDoc-typed JS)

## License

MIT — see [LICENSE](LICENSE). © 2026 Jesteen.
