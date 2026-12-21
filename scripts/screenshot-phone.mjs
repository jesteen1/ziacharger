import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots", "phone");
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ["geolocation"],
  geolocation: { latitude: 1.2955, longitude: 103.8465, accuracy: 25 },
});
const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

// 1. Home (first screen)
await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(outDir, "home-phone.png"), fullPage: false });

// Fresh auth state
await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 90000 });
await page.evaluate(() => {
  localStorage.removeItem("ziacharger-users-v1");
  localStorage.removeItem("ziacharger-session-v1");
});
await page.reload({ waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, "login-phone.png"), fullPage: true });

// Signup
await page.goto(`${baseUrl}/signup`, { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, "signup-phone.png"), fullPage: true });

// Fill signup → OTP verification screen
await page.fill("#signup-name", "Jesteen");
await page.fill("#signup-email", "jesteen.phone@ziacharger.app");
await page.fill("#signup-password", "Charge123!");
await page.fill("#signup-confirm", "Charge123!");
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outDir, "verify-otp-phone.png"), fullPage: true });

// Phone overflow check
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth > window.innerWidth + 1
);

console.log(JSON.stringify({ shots: fs.readdirSync(outDir), overflow, errors }, null, 2));
await browser.close();
