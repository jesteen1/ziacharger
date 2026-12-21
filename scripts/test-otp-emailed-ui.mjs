import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";

// Simulates a successful mail send (network SMTP is blocked in the sandbox) so the
// "Check your inbox" UI branch and the verify step can be exercised end-to-end.
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const email = "jesteen.emailed@ziacharger.test";
const password = "Charge123!";
const outDir = path.resolve(process.cwd(), "screenshots");

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

let sentOtp = null;
let sentPayload = null;
await page.route("**/api/otp/send", async (route) => {
  const body = JSON.parse(route.request().postData() || "{}");
  sentPayload = { email: body.email, name: body.name, otpFormatOk: /^\d{6}$/.test(body.otp || "") };
  sentOtp = body.otp;
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ sent: true }),
  });
});

await page.goto(`${baseUrl}/signup`, { waitUntil: "networkidle", timeout: 90000 });
await page.fill("#signup-name", "Emailed User");
await page.fill("#signup-email", email);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForTimeout(500);

const demoOtpCount = await page.getByTestId("demo-otp").count();
const mainText = await page.locator("main").innerText();
const checkInboxShown = /check your inbox/i.test(mainText) && /code sent/i.test(mainText);
const demoBoxShown = /demo mode/i.test(mainText);
const heading = await page.getByRole("heading", { name: "Enter your OTP" }).innerText();
await page.screenshot({ path: path.join(outDir, "auth-verify-otp-emailed.png"), fullPage: true });

if (!sentOtp) throw new Error("OTP never posted to /api/otp/send");
await page.fill("#otp-code", sentOtp);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForTimeout(800);

const result = {
  heading,
  sentPayload,
  demoOtpCount,
  checkInboxShown,
  demoBoxShown,
  routedTo: page.url(),
  verifiedInStore: await page.evaluate(() => {
    const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
    return { verified: users[0]?.emailVerified === true, otpCleared: !("otpHash" in users[0]) };
  }),
  consoleErrors: errors,
};
console.log(JSON.stringify(result, null, 2));
await browser.close();
