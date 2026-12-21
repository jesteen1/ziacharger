import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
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

await context.addInitScript(() => {
  window.__forceDenied = false;
  window.__clearWatchCalls = 0;

  const originalQuery = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (descriptor) => {
    if (descriptor && descriptor.name === "geolocation" && window.__forceDenied) {
      return { state: "denied", name: "geolocation" };
    }
    return originalQuery(descriptor);
  };

  const originalClear = navigator.geolocation.clearWatch.bind(navigator.geolocation);
  navigator.geolocation.clearWatch = (id) => {
    window.__clearWatchCalls += 1;
    return originalClear(id);
  };
});

const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});

await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });

// 1. Enable GPS (Playwright grants permission).
await page.getByRole("button", { name: /Enable Live GPS/i }).click();
await page.waitForTimeout(1500);
const before = await page.locator("header button").filter({ hasText: /GPS/i }).first().innerText();

// 2. Simulate the user revoking location permission mid-watch.
await page.evaluate(() => {
  window.__forceDenied = true;
});

// 3. The 5-second interval should detect "denied", clear the watch and report.
await page.waitForFunction(
  () => document.body.innerText.includes("GPS permission was disabled"),
  { timeout: 9000 }
);
await page.waitForTimeout(300);

const state = await page.evaluate(() => ({
  banner: document.body.innerText.includes("GPS permission was disabled"),
  permissionBadge: document.body.innerText.includes("Location blocked"),
  clearWatchCalls: window.__clearWatchCalls,
}));

const after = await page.locator("header button").filter({ hasText: /GPS/i }).first().innerText();
const afterAria = await page.locator("header button").filter({ hasText: /GPS/i }).first().getAttribute("aria-label");

await page.screenshot({ path: "screenshots/responsive/gps-permission-revoked.png", fullPage: false });

console.log(
  JSON.stringify(
    {
      buttonBefore: before.replace(/\s+/g, " ").trim(),
      buttonAfter: after.replace(/\s+/g, " ").trim(),
      buttonAfterAria: afterAria,
      ...state,
      consoleErrors: errors,
    },
    null,
    2
  )
);

await browser.close();
