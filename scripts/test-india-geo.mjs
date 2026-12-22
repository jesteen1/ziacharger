import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

// ---- Verify the source data: 763 districts, exactly 2 stations each ----
const districtFile = fs.readFileSync(
  path.join(process.cwd(), "app", "api", "indiaDistricts.ts"),
  "utf8"
);
const rowRe = /\{\s*district:\s*"((?:[^"\\]|\\.)*)",\s*state:\s*"((?:[^"\\]|\\.)*)",\s*lat:\s*(-?[\d.]+),\s*lng:\s*(-?[\d.]+)\s*\}/g;
const rows = [];
let m;
while ((m = rowRe.exec(districtFile))) {
  rows.push({ district: m[1], state: m[2], lat: Number(m[3]), lng: Number(m[4]) });
}
const byDistrict = new Map();
for (const r of rows) {
  const key = `${r.state}::${r.district}`;
  byDistrict.set(key, (byDistrict.get(key) ?? 0) + 1);
}
const dataset = {
  districtRows: rows.length,
  uniqueDistrictKeys: byDistrict.size,
  states: new Set(rows.map((r) => r.state)).size,
  // evStore builds 2 stations per district row → 1526 stations in the UI.
  totalStations: rows.length * 2,
  allInsideIndiaBounds: rows.every(
    (r) => r.lat > 6 && r.lat < 38 && r.lng > 68 && r.lng < 98
  ),
};

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ["geolocation"],
  geolocation: { latitude: 28.6139, longitude: 77.209, accuracy: 15 },
});
await context.addInitScript(() => {
  try {
    const now = new Date().toISOString();
    if (!localStorage.getItem("ziacharger-users-v1")) {
      localStorage.setItem(
        "ziacharger-users-v1",
        JSON.stringify([
          {
            id: "geo_user",
            name: "Geo Tester",
            email: "geo@test.local",
            role: "user",
            emailVerified: true,
            createdAt: now,
            passwordHash:
              "$2b$10$xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
          },
        ])
      );
    }
    localStorage.setItem(
      "ziacharger-session-v1",
      JSON.stringify({
        id: "geo_user",
        name: "Geo Tester",
        email: "geo@test.local",
        role: "user",
        emailVerified: true,
        createdAt: now,
      })
    );
  } catch {}
});

const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

const checks = {};

// ---- Inside India: Delhi ----
const t0 = Date.now();
await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(1200);
checks.mapLoadMs = Date.now() - t0;

const inBody = await page.locator("body").innerText();
checks.delhi = {
  mapVisible: (await page.locator(".leaflet-container").count()) > 0,
  outOfIndiaMessageShown: /not available outside India/i.test(inBody),
  targetStationVisible: inBody.includes("Central Delhi City EV Hub"),
  noHotelMention: !/hotel/i.test(inBody),
};
checks.districtSelectOptions = await page.locator("select").first().locator("option").count();
checks.districtOptgroups = await page.locator("select").first().locator("optgroup").count();
const cardSelector = "div.p-5.rounded-2xl";
checks.totalStationsHeading = (await page.locator("body").innerText()).includes("Stations List (1526)");
checks.visibleCardsInitially = await page.locator(cardSelector).count();

// One district filter should show exactly 2 stations (2 per district).
await page.locator("select").first().selectOption("Delhi::Central Delhi");
await page.waitForTimeout(600);
checks.centralDelhi = {
  heading: await page.locator("h3").filter({ hasText: "Stations List" }).innerText(),
  cards: await page.locator(cardSelector).count(),
};
await page.locator("select").first().selectOption("All Districts");
await page.waitForTimeout(500);
const showMore = page.getByRole("button", { name: /Show more stations/ });
checks.showMoreLabel = (await showMore.count()) ? await showMore.innerText() : null;
if (await showMore.count()) {
  await showMore.click();
  await page.waitForTimeout(500);
  checks.visibleCardsAfterMore = await page.locator(cardSelector).count();
}
await page.screenshot({ path: path.join(outDir, "india-geo-inside.png"), fullPage: false });

// ---- Inside India: Port Blair and Mumbai still work ----
await context.setGeolocation({ latitude: 11.6234, longitude: 92.7265, accuracy: 20 });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(700);
checks.portBlairInside = (await page.locator(".leaflet-container").count()) > 0;

await context.setGeolocation({ latitude: 19.076, longitude: 72.8777, accuracy: 20 });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(700);
checks.mumbaiInside = (await page.locator(".leaflet-container").count()) > 0;

// ---- Outside India: Colombo, Sri Lanka → message + no data ----
await context.setGeolocation({ latitude: 6.9271, longitude: 79.8612, accuracy: 20 });
await page.reload({ waitUntil: "domcontentloaded" });
await page
  .waitForFunction(() => document.body.innerText.includes("not available outside India"), null, {
    timeout: 15000,
  })
  .catch(() => {});
await page.waitForTimeout(800);
const colomboText = await page.locator("body").innerText();
checks.colomboOutside = {
  messageShown: /Sorry, our service is not available outside India\./i.test(colomboText),
  mapHidden: (await page.locator(".leaflet-container").count()) === 0,
  stationDataHidden:
    !/Central Delhi City EV Hub/.test(colomboText) && !/STN-IN-/.test(colomboText),
};
await page.screenshot({ path: path.join(outDir, "india-geo-outside.png"), fullPage: false });

// ---- Outside India: Singapore → same message ----
await context.setGeolocation({ latitude: 1.29027, longitude: 103.851959, accuracy: 20 });
await page.reload({ waitUntil: "domcontentloaded" });
await page
  .waitForFunction(() => document.body.innerText.includes("not available outside India"), null, {
    timeout: 15000,
  })
  .catch(() => {});
await page.waitForTimeout(800);
checks.singaporeOutside = {
  messageShown: /Sorry, our service is not available outside India\./i.test(
    await page.locator("body").innerText()
  ),
  mapHidden: (await page.locator(".leaflet-container").count()) === 0,
};

console.log(
  JSON.stringify({ dataset, checks, consoleErrors: errors }, null, 2)
);
await browser.close();
