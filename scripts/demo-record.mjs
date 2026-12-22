import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3012";
const outDir = path.resolve(process.cwd(), "screenshots", "demo");
const rawDir = path.join(outDir, "raw");
fs.rmSync(rawDir, { recursive: true, force: true });
fs.mkdirSync(rawDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: rawDir, size: { width: 1440, height: 900 } },
  permissions: ["geolocation"],
  geolocation: { latitude: 28.6139, longitude: 77.209, accuracy: 25 },
  colorScheme: "dark",
});

const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

// 1) Home
await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(1500);

// 2) Home -> Log in -> Create an account
await page.getByRole("link", { name: "Log in" }).first().click();
await page.waitForURL("**/login", { timeout: 20000 });
await page.waitForTimeout(1000);
await page.getByRole("link", { name: /Create an account/i }).click();
await page.waitForURL("**/signup", { timeout: 20000 });
await page.waitForTimeout(1000);

// 3) Signup data entry
await page.fill("#signup-name", "Jesteen Demo");
await page.fill("#signup-email", "jesteen.demo@ziacharger.app");
await page.fill("#signup-password", "Charge123!");
await page.fill("#signup-confirm", "Charge123!");
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, "01-data-entry-signup.png"), fullPage: true });

// 4) Create account -> OTP step
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForTimeout(800);
const otp = (await page.getByTestId("demo-otp").innerText()).trim();
await page.fill("#otp-code", otp);
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outDir, "02-data-entry-otp.png"), fullPage: true });

await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(1400);

// 5) Enable live GPS
await page.getByRole("button", { name: /Enable live GPS tracking/i }).click();
await page.waitForTimeout(1800);

// 6) Report STN-IN-0329 broken 10 times
const card = page.locator("div.p-5.rounded-2xl", { hasText: "STN-IN-0329" }).first();
await card.scrollIntoViewIfNeeded();
await page.waitForTimeout(500);
const brokenBtn = card.getByRole("button", { name: /Broken/i });
for (let i = 0; i < 10; i += 1) {
  await brokenBtn.click();
  await page.waitForTimeout(300);
}
await page.waitForTimeout(900);
await card.scrollIntoViewIfNeeded();
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outDir, "03-station-faulty-ticket.png"), fullPage: false });

// 7) Maintenance console
await page.getByRole("link", { name: "Maintenance console" }).click();
await page.waitForURL("**/maintenance", { timeout: 20000 });
await page.waitForTimeout(1000);

const driverTicket = page.locator("div.p-4.rounded-xl", { hasText: "10 driver reports" }).first();
await driverTicket.scrollIntoViewIfNeeded();
await driverTicket.getByRole("button", { name: "Start repair" }).click();
await page.waitForTimeout(600);
await driverTicket.getByRole("button", { name: "Mark resolved" }).click();
await page.waitForTimeout(600);

const stationRow = page
  .locator("div.p-4.rounded-xl", { hasText: "broken reports:" })
  .filter({ hasText: "Central Delhi City EV Hub" })
  .first();
await stationRow.scrollIntoViewIfNeeded();
await stationRow.getByRole("button", { name: "Available", exact: true }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(outDir, "04-maintenance-console.png"), fullPage: false });
await page.waitForTimeout(900);

// 8) Back to map
await page.getByRole("link", { name: "← Back to customer map" }).click();
await page.waitForURL("**/ev-stations", { timeout: 20000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(1300);

// 9) Logout -> login
await page.getByRole("button", { name: "Log out" }).click();
await page.waitForTimeout(800);
await page.getByRole("link", { name: "Log in" }).click();
await page.waitForURL("**/login", { timeout: 20000 });
await page.waitForTimeout(800);
await page.fill("#login-email", "jesteen.demo@ziacharger.app");
await page.fill("#login-password", "Charge123!");
await page.waitForTimeout(400);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(1600);

const video = page.video();
await page.close();
await context.close();
const videoPath = path.join(outDir, "ev-station-demo.webm");
if (video) await video.saveAs(videoPath);
await browser.close();

console.log(
  JSON.stringify(
    {
      otpFormatOk: /^\d{6}$/.test(otp),
      videoPath,
      videoBytes: fs.existsSync(videoPath) ? fs.statSync(videoPath).size : 0,
      screenshots: fs
        .readdirSync(outDir)
        .filter((f) => f.endsWith(".png")),
      consoleErrors: errors,
    },
    null,
    2
  )
);
