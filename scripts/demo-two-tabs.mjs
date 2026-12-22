import { chromium } from "playwright";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/**
 * Records a two-pane demo video: customer tab (left) + maintenance tab (right).
 * Two separate browser contexts are used because the demo stores the login
 * session in localStorage (shared across tabs of one profile), while the app
 * data is shared through MongoDB (run a server with MONGODB_URL/MONGODB_DB).
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3012 node scripts/demo-two-tabs.mjs
 * (start the server with a throwaway MongoDB database first)
 */
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3012";
const rawDir = "/tmp/ev-video-raw";
const webmC = "/tmp/ev-video-customer.webm";
const webmM = "/tmp/ev-video-maintenance.webm";
const outDir = path.resolve(process.cwd(), "screenshots", "demo");
const mp4 = path.join(outDir, "ev-station-two-tabs.mp4");
fs.rmSync(rawDir, { recursive: true, force: true });
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const ffmpeg =
  process.env.FFMPEG ||
  (fs.existsSync("/tmp/ffmpeg-static-install/node_modules/ffmpeg-static/ffmpeg")
    ? "/tmp/ffmpeg-static-install/node_modules/ffmpeg-static/ffmpeg"
    : "ffmpeg");

const STATION = { id: "STN-IN-0329", name: "Central Delhi City EV Hub", lat: 28.648781, lng: 77.217158 };
const STAFF_STATION_ID = "STN-IN-0333";
const CUSTOMER = { name: "Demo Driver", email: "driver@demo.test", password: "DemoPass123!" };
const STAFF = { name: "Demo Staff", email: "staff@demo.test", password: "DemoPass123!" };
const PASSWORD_HASH = await bcrypt.hash(CUSTOMER.password, 10);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const errors = [];
const attach = (page, tag) => {
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`${tag}: ${msg.text()}`);
  });
  page.on("pageerror", (err) => errors.push(`${tag}: ${String(err)}`));
};

async function makeContext(geolocation) {
  const context = await browser.newContext({
    viewport: { width: 960, height: 1080 },
    recordVideo: { dir: rawDir, size: { width: 960, height: 1080 } },
    permissions: ["geolocation"],
    geolocation,
  });
  await context.addInitScript(
    ({ hash }) => {
      try {
        if (!localStorage.getItem("ziacharger-users-v1")) {
          const now = new Date().toISOString();
          localStorage.setItem(
            "ziacharger-users-v1",
            JSON.stringify([
              {
                id: "demo_customer",
                name: "Demo Driver",
                email: "driver@demo.test",
                role: "user",
                emailVerified: true,
                createdAt: now,
                passwordHash: hash,
              },
              {
                id: "demo_staff",
                name: "Demo Staff",
                email: "staff@demo.test",
                role: "maintenance",
                emailVerified: true,
                createdAt: now,
                passwordHash: hash,
              },
            ])
          );
        }
      } catch {}
    },
    { hash: PASSWORD_HASH }
  );
  return context;
}

const ctxC = await makeContext({
  latitude: STATION.lat + 0.0018, // ~200 m away → broken report must be rejected
  longitude: STATION.lng,
  accuracy: 12,
});
const ctxM = await makeContext({
  latitude: STATION.lat,
  longitude: STATION.lng,
  accuracy: 8,
});

const pageC = await ctxC.newPage();
const pageM = await ctxM.newPage();
attach(pageC, "customer");
attach(pageM, "maintenance");
const videoC = pageC.video();
const videoM = pageM.video();

const notifyCalls = [];
await pageM.route("**/api/notify", async (route) => {
  let body = {};
  try {
    body = JSON.parse(route.request().postData() || "{}");
  } catch {}
  notifyCalls.push(body);
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ sent: true }),
  });
});

const checks = {};
const cardC = () => pageC.locator("div.p-5.rounded-2xl", { hasText: STATION.id }).first();
const scrollTop = async (page) => {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await wait(900);
};

try {
  // ---- 0) Both "tabs" start at the login page --------------------------------
  await Promise.all([
    pageC.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 60000 }),
    pageM.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 60000 }),
  ]);
  await pageC.waitForSelector("#login-email");
  await pageM.waitForSelector("#login-email");
  await wait(1400);

  // ---- 1) Customer logs in via the form -------------------------------------
  await pageC.fill("#login-email", CUSTOMER.email);
  await pageC.fill("#login-password", CUSTOMER.password);
  await wait(700);
  await pageC.getByRole("button", { name: "Log in", exact: true }).click();
  await pageC.waitForURL("**/ev-stations", { timeout: 30000 });
  await pageC.waitForSelector(".leaflet-container", { timeout: 30000 });
  await wait(2400);
  checks.customerLoginOk = pageC.url().endsWith("/ev-stations");

  // ---- 2) Maintenance staff logs in via the form -----------------------------
  await pageM.fill("#login-email", STAFF.email);
  await pageM.fill("#login-password", STAFF.password);
  await wait(700);
  await pageM.getByRole("button", { name: "Log in", exact: true }).click();
  await pageM.waitForURL("**/maintenance", { timeout: 30000 });
  await pageM
    .getByRole("heading", { name: /Repair Tickets & Station Status/ })
    .waitFor({ timeout: 20000 });
  await wait(1800);
  checks.staffLoginOk = pageM.url().endsWith("/maintenance");

  // ---- 3) Maintenance tries the customer portal → wrong role, no data --------
  await pageM.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded" });
  await pageM
    .waitForFunction(() => document.body.innerText.includes("Wrong role"), null, {
      timeout: 15000,
    })
    .catch(() => {});
  await wait(2200);
  const wrongRoleText = await pageM.locator("main").innerText();
  checks.maintenanceBlockedFromCustomerPortal =
    /Wrong role/i.test(wrongRoleText) &&
    !/Central Delhi City EV Hub/.test(wrongRoleText) &&
    !/STN-IN-/.test(wrongRoleText);
  await pageM.goto(`${baseUrl}/maintenance`, { waitUntil: "domcontentloaded" });
  await pageM
    .getByRole("heading", { name: /Repair Tickets & Station Status/ })
    .waitFor({ timeout: 20000 });
  await wait(1000);

  // ---- 4) Customer tries the maintenance console → blocked -------------------
  await pageC.goto(`${baseUrl}/maintenance`, { waitUntil: "domcontentloaded" });
  await pageC
    .waitForFunction(() => document.body.innerText.includes("Maintenance team access only"), null, {
      timeout: 15000,
    })
    .catch(() => {});
  await wait(2200);
  const custBlockedText = await pageC.locator("main").innerText();
  checks.customerBlockedFromConsole =
    /Maintenance team access only/i.test(custBlockedText) &&
    !/Repair Tickets & Station Status/.test(custBlockedText);
  await pageC.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded" });
  await pageC.waitForSelector(".leaflet-container", { timeout: 30000 });
  await wait(1800);

  // ---- 5) Broken report from ~200 m away → rejected (50 m rule) --------------
  await cardC().scrollIntoViewIfNeeded();
  await wait(700);
  await cardC().getByRole("button", { name: /Broken/i }).click();
  await pageC
    .waitForFunction(() => document.body.innerText.includes("count only within 50 m"), null, {
      timeout: 12000,
    })
    .catch(() => {});
  await scrollTop(pageC);
  await wait(2300);
  const farText = await pageC.locator("main").innerText();
  checks.farReportIgnored =
    /count only within 50 m/.test(farText) &&
    (await pageC.evaluate((stationId) => {
      const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null");
      return s?.stations?.find((x) => x.id === stationId)?.reportsCount?.faulty === 0;
    }, STATION.id));

  // ---- 6) At the charger: 10 broken reports → Faulty + ticket ---------------
  await ctxC.setGeolocation({ latitude: STATION.lat, longitude: STATION.lng, accuracy: 8 });
  await wait(400);
  await cardC().scrollIntoViewIfNeeded();
  await wait(500);
  for (let i = 1; i <= 10; i += 1) {
    await cardC().getByRole("button", { name: /Broken/i }).click();
    await pageC.waitForFunction(
      (n) => {
        try {
          const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null");
          return s?.stations?.find((x) => x.id === "STN-IN-0329")?.reportsCount?.faulty === n;
        } catch {
          return false;
        }
      },
      i,
      { timeout: 8000 }
    );
    await wait(i === 10 ? 500 : 300);
  }
  await pageC
    .waitForFunction(() => document.body.innerText.includes("repair ticket was opened"), null, {
      timeout: 8000,
    })
    .catch(() => {});
  await scrollTop(pageC);
  await wait(2500);

  const cState1 = await pageC.evaluate(() =>
    JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null")
  );
  const st1 = cState1?.stations?.find((s) => s.id === STATION.id);
  const ticket1 = cState1?.tickets?.find((t) => t.stationId === STATION.id);
  checks.threshold = {
    stationStatus: st1?.status,
    faulty: st1?.reportsCount?.faulty,
    ticketId: ticket1?.id,
    raiserName: ticket1?.raiserName,
    raiserEmail: ticket1?.raiserEmail,
  };

  // My Raised Tickets (only this customer's ticket)
  const myTicketsHeading = pageC.getByRole("heading", { name: /My Raised Tickets/ });
  await myTicketsHeading.scrollIntoViewIfNeeded();
  await wait(1300);
  const myTicketCard = pageC
    .locator('div[title="Raised by: Customer — Demo Driver"]')
    .filter({ hasText: ticket1?.id ?? "__none__" })
    .first();
  await myTicketCard.hover().catch(() => {});
  await wait(1900);
  checks.customerRaisedView = {
    heading: await myTicketsHeading.innerText(),
    hoverTitle: (await myTicketCard.count()) ? await myTicketCard.getAttribute("title") : null,
  };

  // ---- 7) Maintenance sees the ticket, GPS-blocked close, then closes -------
  await pageM.goto(`${baseUrl}/maintenance`, { waitUntil: "domcontentloaded" });
  const mTicketCard = pageM
    .locator('div.p-4.rounded-xl[title="Raised by: Customer — Demo Driver"]')
    .filter({ hasText: ticket1?.id ?? "__none__" })
    .first();
  await mTicketCard.waitFor({ timeout: 20000 });
  await wait(700);
  await pageM.getByRole("heading", { name: /Tickets \(/ }).scrollIntoViewIfNeeded();
  await wait(1300);
  checks.maintenanceSawTicket = (await mTicketCard.count()) > 0;
  await mTicketCard.hover().catch(() => {});
  await wait(1400);

  // GPS blocked → alert, ticket stays Open
  await pageM.evaluate(() => {
    const geo = navigator.geolocation;
    window.__origGeo = geo.getCurrentPosition.bind(geo);
    Object.defineProperty(geo, "getCurrentPosition", {
      configurable: true,
      value: (_ok, err) => {
        if (err) err({ code: 1, message: "User denied Geolocation" });
      },
    });
  });
  await mTicketCard.getByRole("button", { name: "Close ticket" }).click();
  await pageM.waitForSelector('main [role="alert"]', { timeout: 10000 });
  await wait(2700);
  const blockedAlert = await pageM.locator('main [role="alert"]').first().innerText();
  checks.gpsBlockedClose = {
    alert: blockedAlert.slice(0, 120),
    stillOpen: await pageM.evaluate((id) => {
      const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null");
      return s?.tickets?.find((t) => t.id === id)?.status ?? null;
    }, ticket1?.id),
  };

  // Restore GPS → close succeeds: Resolved + station Available + closure log
  await pageM.evaluate(() =>
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      configurable: true,
      value: window.__origGeo,
    })
  );
  await mTicketCard.getByRole("button", { name: "Close ticket" }).click();
  await pageM.waitForFunction(
    (id) => {
      try {
        const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null");
        const t = s?.tickets?.find((x) => x.id === id);
        return t?.status === "Resolved" && t?.thankYouSent === true;
      } catch {
        return false;
      }
    },
    ticket1?.id,
    { timeout: 20000 }
  );
  await wait(1500);
  await scrollTop(pageM);
  await wait(1400);
  const closeBannerText = await pageM.locator("main").innerText();
  checks.closeResult = {
    bannerHasAvailable: /back to Available/i.test(closeBannerText),
    bannerHasEmail: /Thank-you email sent/i.test(closeBannerText),
    notifyPayload: notifyCalls[notifyCalls.length - 1] ?? null,
  };
  await pageM.getByRole("heading", { name: /Closed tickets/ }).scrollIntoViewIfNeeded();
  await wait(2800);
  const closureText = await pageM.locator("main").innerText();
  checks.closureLog =
    /Closed by:/.test(closureText) &&
    closureText.includes("Demo Staff") &&
    closureText.includes("driver@demo.test") &&
    closureText.includes("1");
  await pageM.fill("#station-search", STATION.id);
  await wait(600);
  const mStation101 = pageM.locator("div.p-4.rounded-xl", { hasText: STATION.id }).first();
  await mStation101.scrollIntoViewIfNeeded();
  await wait(1800);
  checks.station101AvailableInConsole = (await mStation101.innerText()).includes("Available");

  // ---- 8) Customer tab reloads: station Available + Resolved + thank-you -----
  await pageC.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded" });
  await pageC.waitForSelector(".leaflet-container", { timeout: 30000 });
  await pageC
    .waitForFunction(() => document.body.innerText.includes("Thank you! Your report helped us fix this charger"), null, {
      timeout: 15000,
    })
    .catch(() => {});
  await wait(800);
  await cardC().scrollIntoViewIfNeeded();
  await wait(1800);
  checks.customerStationAvailable = (await cardC().innerText()).includes("Available");
  await pageC.getByRole("heading", { name: /My Raised Tickets/ }).scrollIntoViewIfNeeded();
  await wait(2600);
  checks.customerThankYou = (await pageC.locator("main").innerText()).includes(
    "Thank you! Your report helped us fix this charger"
  );

  // ---- 9) Staff raises a ticket by setting a New Delhi station Faulty; hover label; close -
  await pageM.fill("#station-search", STAFF_STATION_ID);
  await wait(600);
  const mStation103 = pageM.locator("div.p-4.rounded-xl", { hasText: STAFF_STATION_ID }).first();
  await mStation103.scrollIntoViewIfNeeded();
  await wait(500);
  await mStation103.getByRole("button", { name: "Faulty", exact: true }).click();
  await wait(900);
  await pageM.getByRole("heading", { name: /Tickets \(/ }).scrollIntoViewIfNeeded();
  await wait(1500);
  const staffCard = pageM
    .locator('div[title="Raised by: Staff — Demo Staff"]')
    .filter({ hasText: "New Delhi" })
    .first();
  await staffCard.scrollIntoViewIfNeeded().catch(() => {});
  await staffCard.hover().catch(() => {});
  await wait(1700);
  checks.staffTicketHover = (await staffCard.count())
    ? await staffCard.getAttribute("title")
    : null;
  await staffCard.getByRole("button", { name: "Close ticket" }).click();
  await pageM.waitForFunction(
    () => {
      try {
        const s = JSON.parse(localStorage.getItem("ziacharger-demo-v1") || "null");
        return s?.tickets?.some(
          (t) => t.stationId === "STN-IN-0333" && t.raiserType === "staff" && t.status === "Resolved"
        );
      } catch {
        return false;
      }
    },
    null,
    { timeout: 15000 }
  );
  await wait(700);
  await pageM.getByRole("heading", { name: /Closed tickets/ }).scrollIntoViewIfNeeded();
  await wait(2500);
  checks.closureLogCount2 = (await pageM.getByRole("heading", { name: /Closed tickets/ }).innerText()).includes("2");

  // Customer tab still only sees its own single ticket (staff ticket hidden)
  await pageC.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded" });
  await pageC.waitForSelector(".leaflet-container", { timeout: 30000 });
  await wait(1300);
  await pageC.getByRole("heading", { name: /My Raised Tickets/ }).scrollIntoViewIfNeeded();
  await wait(2500);
  checks.customerStillOnlyOwn = (await pageC.getByRole("heading", { name: /My Raised Tickets/ }).innerText()).includes("(1)");
  await wait(900);
} catch (err) {
  errors.push("SCRIPT: " + (err instanceof Error ? err.message : String(err)));
  console.error("Recording error:", err);
} finally {
  // Close the pages first so Playwright finalizes each recording, then save the
  // videos while the browser is still open.
  await pageC.close().catch(() => {});
  await pageM.close().catch(() => {});
  await videoC?.saveAs(webmC).catch((e) => errors.push("save customer video: " + e));
  await videoM?.saveAs(webmM).catch((e) => errors.push("save maintenance video: " + e));
  await ctxC.close().catch(() => {});
  await ctxM.close().catch(() => {});
  await browser.close().catch(() => {});
}

let convertInfo = null;
if (fs.existsSync(webmC) && fs.existsSync(webmM)) {
  const res = spawnSync(
    ffmpeg,
    [
      "-y",
      "-i", webmC,
      "-i", webmM,
      "-filter_complex",
      "[0:v]scale=960:1080,setsar=1,fps=25[a];[1:v]scale=960:1080,setsar=1,fps=25[b];[a][b]hstack=inputs=2[v]",
      "-map", "[v]",
      "-c:v", "libx264",
      "-preset", "medium",
      "-crf", "26",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-r", "25",
      mp4,
    ],
    { encoding: "utf8" }
  );
  convertInfo = {
    status: res.status,
    mp4,
    bytes: fs.existsSync(mp4) ? fs.statSync(mp4).size : 0,
    stderrTail: res.status === 0 ? undefined : (res.stderr || "").slice(-600),
  };
}

console.log(
  JSON.stringify(
    {
      checks,
      convertInfo,
      consoleErrors: errors,
    },
    null,
    2
  )
);
