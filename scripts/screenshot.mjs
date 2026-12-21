import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  permissions: ["geolocation"],
  geolocation: { latitude: 1.2955, longitude: 103.8465, accuracy: 25 },
});

// The customer app now requires a logged-in user — set a demo session for these checks.
await context.addInitScript(() => {
  try {
    if (!localStorage.getItem("ziacharger-session-v1")) {
      localStorage.setItem(
        "ziacharger-session-v1",
        JSON.stringify({
          id: "audit_user",
          name: "Audit User",
          email: "audit@ziacharger.test",
          role: "user",
          emailVerified: true,
          createdAt: new Date().toISOString(),
        })
      );
    }
  } catch {}
});

const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

// Home / intro page (full page).
await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(1500);
const homeTitle = await page.title();
await page.screenshot({ path: path.join(outDir, "ev-station-home.png"), fullPage: true });

await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(2500);

const title = await page.title();

// Exercise the gpstracker permission + watchPosition flow.
await page.getByRole("button", { name: /Enable Live GPS/i }).click();
await page.waitForTimeout(2500);

const gpsButtonText = await page
  .locator("header button")
  .filter({ hasText: /GPS/i })
  .first()
  .innerText();

// Open a station popup on the map for the screenshot.
const pins = page.locator(".ev-pin");
const pinCount = await pins.count();
if (pinCount > 0) {
  await pins.first().click();
  await page.waitForTimeout(800);
}

await page.screenshot({ path: path.join(outDir, "ev-station-map.png"), fullPage: false });
await page.screenshot({ path: path.join(outDir, "ev-station-full.png"), fullPage: true });

// Ask the agent a question via a quick chip and capture it.
const chip = page.getByRole("button", { name: "Nearest CCS2 charger" });
if (await chip.count()) {
  await chip.first().click();
  await page.waitForTimeout(1100);
  await page.evaluate(() => {
    document.querySelectorAll(".overflow-y-auto").forEach((el) => {
      el.scrollTop = el.scrollHeight;
    });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, "ev-station-agent.png"), fullPage: false });
}

console.log(
  JSON.stringify(
    {
      title,
      homeTitle,
      gpsButtonText: gpsButtonText.replace(/\s+/g, " ").trim(),
      pinCount,
      screenshots: fs.readdirSync(outDir),
      errors,
    },
    null,
    2
  )
);

await browser.close();
