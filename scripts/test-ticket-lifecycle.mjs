import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const STATION = {
  id: "STN-IN-0329",
  name: "Central Delhi City EV Hub",
  lat: 28.648781,
  lng: 77.217158,
};
const STAFF_STATION = { id: "STN-IN-0333", name: "New Delhi City EV Hub" };
const DRIVERS = Array.from({ length: 10 }, (_, i) => ({
  name: `Driver ${i + 1}`,
  email: `driver${i + 1}@test.local`,
}));
const MAINT = { name: "Maint Staff", email: "maint@test.local", role: "maintenance" };

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ["geolocation"],
  geolocation: { latitude: STATION.lat, longitude: STATION.lng, accuracy: 8 },
});
const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));
if (process.env.DEBUG_DB) {
  page.on("response", async (res) => {
    if (!res.url().includes("/api/db")) return;
    if (res.request().method() !== "PUT") return;
    let body = "";
    try {
      body = await res.text();
    } catch {}
    console.log("DB PUT", res.status(), body.slice(0, 90), "at", new Date().toISOString().slice(11, 23));
  });
}

const notifyRequests = [];
await page.route("**/api/notify", async (route) => {
  let body = {};
  try {
    body = JSON.parse(route.request().postData() || "{}");
  } catch {}
  notifyRequests.push(body);
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ sent: true }),
  });
});

const sessionFor = (person, role) => ({
  id: `${role}_${person.email}`,
  name: person.name,
  email: person.email,
  role,
  emailVerified: true,
  createdAt: new Date().toISOString(),
});

async function setSession(person, role) {
  await page.evaluate(
    (session) => localStorage.setItem("ziacharger-session-v1", JSON.stringify(session)),
    sessionFor(person, role)
  );
}

async function gotoStationsAs(person, role = "user") {
  await setSession(person, role);
  // Wait for the Mongo-backed store GET so remote state has hydrated before acting.
  const remoteGet = page
    .waitForResponse(
      (res) => res.url().includes("/api/db?key=ev") && res.request().method() === "GET",
      { timeout: 6000 }
    )
    .catch(() => null);
  await page.goto(`${baseUrl}/ev-stations`, {
    waitUntil: "domcontentloaded",
    timeout: 90000,
  });
  await remoteGet;
  await stationCard().waitFor({ timeout: 20000 });
  await page.waitForTimeout(350);
}

async function waitForNextPut(action) {
  const t0 = Date.now();
  const put = page
    .waitForResponse(
      (res) => res.url().endsWith("/api/db") && res.request().method() === "PUT",
      { timeout: 15000 }
    )
    .catch(() => null);
  await action();
  const res = await put;
  if (process.env.DEBUG_LC) {
    const body = res ? await res.text().catch(() => "") : "NO_RESPONSE";
    console.log("PUT", res ? res.status() : "timeout", Date.now() - t0, "ms", body.slice(0, 80));
  }
  await page.waitForTimeout(120);
}

function stationCard() {
  return page.locator("div.p-5.rounded-2xl", { hasText: STATION.id }).first();
}

async function readState() {
  return page.evaluate(() => {
    const raw = localStorage.getItem("ziacharger-demo-v1");
    return raw ? JSON.parse(raw) : null;
  });
}

// Fresh state + seed users (auth itself is covered by test-auth-pages / test-maintenance-signup)
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.evaluate(() => {
  localStorage.removeItem("ziacharger-demo-v1");
  localStorage.removeItem("ziacharger-users-v1");
  localStorage.removeItem("ziacharger-session-v1");
});

// Logged-out customer gate
await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(400);
const gateLoggedOutText = await page.locator("main").innerText();
const loggedOutGateOk = /Log in to use the charger map/i.test(gateLoggedOutText);

// Seed 10 customer users + 1 maintenance user directly into localStorage
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.evaluate(
  ({ drivers, maint }) => {
    const hash =
      "$2b$10$seedseedseedseedseedseedseedseedseedseedseedseedseedseedse";
    const users = drivers.map((d, i) => ({
      id: `seed_driver_${i + 1}`,
      name: d.name,
      email: d.email,
      role: "user",
      emailVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
    }));
    users.push({
      id: "seed_maint",
      name: maint.name,
      email: maint.email,
      role: "maintenance",
      emailVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
    });
    localStorage.setItem("ziacharger-users-v1", JSON.stringify(users));
  },
  { drivers: DRIVERS, maint: MAINT }
);

// 1) A broken report from ~200 m away must NOT count
await context.setGeolocation({
  latitude: STATION.lat + 0.0018,
  longitude: STATION.lng,
  accuracy: 10,
});
await gotoStationsAs(DRIVERS[0]);
await stationCard().getByRole("button", { name: /Broken/i }).click();
await page
  .waitForFunction(
    () => document.body.innerText.includes("count only within 50 m"),
    null,
    { timeout: 12000 }
  )
  .catch(() => {});
const farBanner = (await page.locator("main").innerText())
  .split("\n")
  .find((line) => line.includes("count only within 50 m")) ?? "";
const farDistance = Number((farBanner.match(/about (\d+) m/) ?? [])[1] ?? 0);
const stateAfterFar = await readState();
const faultyAfterFar =
  stateAfterFar?.stations.find((s) => s.id === STATION.id)?.reportsCount.faulty ?? -1;

// 2) Ten in-range broken reports → Faulty + ticket raised by the last reporter
await context.setGeolocation({
  latitude: STATION.lat,
  longitude: STATION.lng,
  accuracy: 8,
});
let tenthBanner = "";
for (let i = 1; i <= 10; i += 1) {
  await gotoStationsAs(DRIVERS[i - 1]);
  if (process.env.DEBUG_LC) {
    const f0 = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null"); return { faulty: s?.stations?.find((x) => x.id === "STN-IN-0329")?.reportsCount?.faulty, reports: s?.reports?.length }; });
    console.log("iter", i, "before-click", JSON.stringify(f0));
  }
  await waitForNextPut(() => stationCard().getByRole("button", { name: /Broken/i }).click());
  await page.waitForFunction(
    (expected) => {
      const raw = localStorage.getItem("ziacharger-demo-v1");
      if (!raw) return false;
      try {
        const st = JSON.parse(raw).stations.find((s) => s.id === "STN-IN-0329");
        return Boolean(st) && st.reportsCount.faulty === expected;
      } catch {
        return false;
      }
    },
    i,
    { timeout: 12000 }
  );
  await page.waitForTimeout(120);
  if (i === 10) tenthBanner = await page.locator("main").innerText();
}

const stateAfterReports = await readState();
const stationAfter = stateAfterReports.stations.find((s) => s.id === STATION.id);
const ticket = stateAfterReports.tickets.find((t) => t.stationId === STATION.id);
const ticketId = ticket?.id ?? "";
const ticketCreatedOk = Boolean(ticket);
const thresholdBannerShown =
  /Ticket raised for/i.test(tenthBanner) &&
  /thank you for reporting it/i.test(tenthBanner) &&
  /find another working charger/i.test(tenthBanner) &&
  /within 3 hours/i.test(tenthBanner);

// 3) Customers see only their own raised ticket
await gotoStationsAs(DRIVERS[0]);

// Daily limit: Driver 1 already reported this station today → blocked with message.
await stationCard().getByRole("button", { name: /Broken/i }).click();
await page
  .waitForFunction(() => document.body.innerText.includes("already reported"), null, {
    timeout: 8000,
  })
  .catch(() => {});
const dailyLimitText = await page.locator("main").innerText();
const dailyLimitShown =
  /already reported '.*' today/i.test(dailyLimitText) &&
  /again tomorrow/i.test(dailyLimitText);
const stateAfterDailyAttempt = await readState();
const faultyAfterDailyAttempt = stateAfterDailyAttempt?.stations.find(
  (s) => s.id === STATION.id
)?.reportsCount?.faulty;
const driver1ReportsAfterAttempt =
  stateAfterDailyAttempt?.reports?.filter(
    (r) => r.stationId === STATION.id && r.reporterEmail === "driver1@test.local"
  ).length ?? 0;
const dailyLimit = {
  shown: dailyLimitShown,
  faultyAfter: faultyAfterDailyAttempt,
  driver1Reports: driver1ReportsAfterAttempt,
};

const driver1Heading = await page
  .getByRole("heading", { name: /My Raised Tickets/ })
  .innerText();
const driver1SeesTicket = (await page.locator("main").innerText()).includes(ticketId);

await gotoStationsAs(DRIVERS[9]);
const driver10Heading = await page
  .getByRole("heading", { name: /My Raised Tickets/ })
  .innerText();
const driver10Card = page
  .locator('div[title="Raised by: Customer — Driver 10"]')
  .filter({ hasText: ticketId })
  .first();
const driver10SeesTicket = (await driver10Card.count()) > 0;
const customerHoverTitle = driver10SeesTicket
  ? await driver10Card.getAttribute("title")
  : null;
await page.screenshot({
  path: path.join(outDir, "ticket-lifecycle-my-raised.png"),
  fullPage: true,
});

// 4) Maintenance console: hover label + blocked GPS prevents closing
await setSession(MAINT, "maintenance");
await page.goto(`${baseUrl}/maintenance`, {
  waitUntil: "domcontentloaded",
  timeout: 90000,
});
await page.getByRole("heading", { name: /Repair Tickets & Station Status/ }).waitFor({
  timeout: 20000,
});
await page.waitForTimeout(300);

const maintTicketCard = page
  .locator('div.p-4.rounded-xl[title="Raised by: Customer — Driver 10"]')
  .filter({ hasText: ticketId })
  .first();
const maintSeesTicket = (await maintTicketCard.count()) > 0;

// Simulate blocked geolocation permission
await page.evaluate(() => {
  const geo = navigator.geolocation;
  window.__origGeo = geo.getCurrentPosition.bind(geo);
  Object.defineProperty(geo, "getCurrentPosition", {
    configurable: true,
    value: (_ok, err) => {
      if (err) err({ code: 1, message: "User denied Geolocation" });
    },
  });
});
await maintTicketCard.getByRole("button", { name: "Close ticket" }).click();
await page.waitForSelector('main [role="alert"]', { timeout: 10000 });
const gpsBlockedError = await page.locator('main [role="alert"]').first().innerText();
const stateAfterBlockedClose = await readState();
const statusAfterBlockedClose = stateAfterBlockedClose.tickets.find(
  (t) => t.id === ticketId
)?.status;

// Restore geolocation → close succeeds with audit + thank-you email
await page.evaluate(() => {
  Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
    configurable: true,
    value: window.__origGeo,
  });
});
await maintTicketCard.getByRole("button", { name: "Close ticket" }).click();
await page.waitForFunction(
  (id) => {
    const raw = localStorage.getItem("ziacharger-demo-v1");
    if (!raw) return false;
    try {
      const t = JSON.parse(raw).tickets.find((x) => x.id === id);
      return Boolean(t) && t.status === "Resolved" && t.thankYouSent === true;
    } catch {
      return false;
    }
  },
  ticketId,
  { timeout: 20000 }
);
await page.waitForTimeout(400);

const stateAfterClose = await readState();
const closedTicket = stateAfterClose.tickets.find((t) => t.id === ticketId);
const stationAfterClose = stateAfterClose.stations.find((s) => s.id === STATION.id);
const mainAfterClose = await page.locator("main").innerText();
const stationAvailableBanner = /back to Available/i.test(mainAfterClose);
const closureLogShown =
  /Closed tickets \(1\)/.test(mainAfterClose) &&
  mainAfterClose.includes("Closed by:") &&
  mainAfterClose.includes("Maint Staff") &&
  mainAfterClose.includes("maint@test.local") &&
  mainAfterClose.includes("Driver 10");
const thankYouEmailBanner = /Thank-you email sent/i.test(mainAfterClose);
const notifyPayload = notifyRequests[notifyRequests.length - 1] ?? null;
await page.screenshot({
  path: path.join(outDir, "ticket-lifecycle-closure-log.png"),
  fullPage: true,
});

// 5) Staff-raised ticket from a manual station state change + hover label
await page.fill("#station-search", STAFF_STATION.id);
await page.waitForTimeout(500);
const stationCardMaint = page
  .locator("div.p-4.rounded-xl", { hasText: STAFF_STATION.id })
  .first();
await stationCardMaint.getByRole("button", { name: "Faulty", exact: true }).click();
await page.waitForFunction(
  () => {
    const raw = localStorage.getItem("ziacharger-demo-v1");
    if (!raw) return false;
    try {
      const state = JSON.parse(raw);
      return state.tickets.some(
        (t) => t.stationId === "STN-IN-0333" && t.raiserType === "staff"
      );
    } catch {
      return false;
    }
  },
  null,
  { timeout: 10000 }
);
await page.waitForTimeout(300);
const stateAfterStaffTicket = await readState();
const staffTicket = stateAfterStaffTicket.tickets.find(
  (t) => t.stationId === "STN-IN-0333" && t.raiserType === "staff"
);
const staffHoverLabels = await page
  .locator('div[title="Raised by: Staff — Maint Staff"]')
  .count();

// Closing the staff ticket also restores its station to Available (and sends no thank-you email).
const notifyCountBeforeStaffClose = notifyRequests.length;
const staffTicketCard = page
  .locator('div.p-4.rounded-xl[title="Raised by: Staff — Maint Staff"]')
  .filter({ hasText: staffTicket?.id ?? "__none__" })
  .first();
await staffTicketCard.getByRole("button", { name: "Close ticket" }).click();
await page.waitForFunction(
  (id) => {
    const raw = localStorage.getItem("ziacharger-demo-v1");
    if (!raw) return false;
    try {
      const t = JSON.parse(raw).tickets.find((x) => x.id === id);
      return Boolean(t) && t.status === "Resolved";
    } catch {
      return false;
    }
  },
  staffTicket?.id,
  { timeout: 15000 }
);
await page.waitForTimeout(300);
const stateAfterStaffClose = await readState();
const staffTicketAfterClose = stateAfterStaffClose.tickets.find(
  (t) => t.id === staffTicket?.id
);
const staffStationAfterClose = stateAfterStaffClose.stations.find(
  (s) => s.id === "STN-IN-0333"
);

// 6) Customer sees resolved status + thank-you after closure
await gotoStationsAs(DRIVERS[9]);
const driverAfterCloseText = await page.locator("main").innerText();
const customerThankYouShown = /Thank you! Your report helped us fix this charger/i.test(
  driverAfterCloseText
);
const customerStatusResolved = driverAfterCloseText.includes("Resolved");

// 7) Normal user cannot open maintenance console
await setSession(DRIVERS[0], "user");
await page.goto(`${baseUrl}/maintenance`, {
  waitUntil: "domcontentloaded",
  timeout: 90000,
});
await page.waitForTimeout(400);
const normalUserBlocked = /Maintenance team access only/i.test(
  await page.locator("main").innerText()
);

const expectedEmail = DRIVERS[9].email;
console.log(
  JSON.stringify(
    {
      loggedOutGateOk,
      radiusRule: {
        farDistance,
        farBanner: farBanner.slice(0, 140),
        faultyAfterFar,
        farReportIgnored: faultyAfterFar === 0,
      },
      threshold: {
        faultyAfter: stationAfter?.reportsCount.faulty,
        stationStatus: stationAfter?.status,
        ticketCreated: ticketCreatedOk,
        ticketId,
        thresholdBannerShown,
        raiserType: ticket?.raiserType,
        raiserName: ticket?.raiserName,
        raiserEmail: ticket?.raiserEmail,
        ticketStatus: ticket?.status,
      },
      visibility: {
        driver1Heading,
        driver1SeesTicket,
        driver10Heading,
        driver10SeesTicket,
        customerHoverTitle,
        maintSeesTicket,
      },
      dailyLimit,
      close: {
        gpsBlockedError: gpsBlockedError.slice(0, 140),
        statusAfterBlockedClose,
        closedStatus: closedTicket?.status,
        closedByName: closedTicket?.closedByName,
        closedByEmail: closedTicket?.closedByEmail,
        closedAt: closedTicket?.closedAt,
        closeLat: closedTicket?.closeLat,
        closeLng: closedTicket?.closeLng,
        closeAccuracy: closedTicket?.closeAccuracy,
        thankYouSent: closedTicket?.thankYouSent,
        stationStatusAfterClose: stationAfterClose?.status,
        stationAvailableBanner,
        closureLogShown,
        thankYouEmailBanner,
        notifyPayload,
      },
      staffTicket: {
        created: Boolean(staffTicket),
        raiserType: staffTicket?.raiserType,
        raiserName: staffTicket?.raiserName,
        hoverLabelCount: staffHoverLabels,
        closedStatus: staffTicketAfterClose?.status,
        stationStatusAfterClose: staffStationAfterClose?.status,
        noThankYouEmailForStaff: notifyRequests.length === notifyCountBeforeStaffClose,
      },
      customerAfterClose: {
        thankYouShown: customerThankYouShown,
        statusResolved: customerStatusResolved,
      },
      normalUserBlocked,
      consoleErrors: errors,
    },
    null,
    2
  )
);

await browser.close();
