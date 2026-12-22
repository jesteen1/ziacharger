import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

/**
 * Hybrid real-mail OTP E2E:
 * 1. Drives the real /signup page; its POST /api/otp/send is intercepted here
 *    because outbound SMTP ports are blocked in this sandbox.
 * 2. The intercepted code is sent to the Gmail address via the mail integration
 *    (outside this script), then extracted from the actual inbox into
 *    /tmp/zia-mail-otp-extracted.txt.
 * 3. This script waits for that mail-extracted code, enters it in the UI, and
 *    verifies the account creation + redirect + localStorage state.
 */
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const email = process.env.OTP_TEST_EMAIL || "maztertamilha@gmail.com";
const name = process.env.OTP_TEST_NAME || "Harry";
const password = process.env.OTP_TEST_PASSWORD || "DemoPass123!";
const reqFile = "/tmp/zia-mail-otp-request.json";
const codeFile = "/tmp/zia-mail-otp-extracted.txt";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(reqFile, { force: true });
fs.rmSync(codeFile, { force: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

let captured = null;
await page.route("**/api/otp/send", async (route) => {
  let body = {};
  try {
    body = JSON.parse(route.request().postData() || "{}");
  } catch {}
  captured = { email: body.email, name: body.name, otp: body.otp };
  console.log(`OTP request: ${JSON.stringify(captured)}`);
  fs.writeFileSync(reqFile, JSON.stringify(captured));
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ sent: true }),
  });
});

await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector("#signup-name");
await page.fill("#signup-name", name);
await page.fill("#signup-email", email);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 15000 });
console.log("OTP form ready; waiting for inbox-extracted code…");

let code = "";
const deadline = Date.now() + 120000;
while (Date.now() < deadline) {
  if (fs.existsSync(codeFile)) {
    const raw = fs.readFileSync(codeFile, "utf8").trim();
    if (/^\d{6}$/.test(raw)) {
      code = raw;
      break;
    }
  }
  await page.waitForTimeout(500);
}
if (!code) throw new Error("Timed out waiting for mail-extracted OTP in " + codeFile);

await page.fill("#otp-code", code);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(900);

const stored = await page.evaluate(() => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const u = users[0] ?? {};
  const session = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
  return {
    userCount: users.length,
    name: u.name,
    role: u.role,
    emailVerified: u.emailVerified,
    otpCleared: !("otpHash" in u),
    bcrypt: typeof u.passwordHash === "string" && u.passwordHash.startsWith("$2"),
    sessionEmail: session?.email ?? null,
    sessionVerified: session?.emailVerified ?? null,
  };
});
await page.screenshot({ path: path.join(outDir, "otp-mail-verified.png"), fullPage: false });

console.log(
  JSON.stringify(
    {
      email,
      name: captured?.name ?? name,
      capturedOtpFormatOk: /^\d{6}$/.test(captured?.otp ?? ""),
      mailCodePresent: /^\d{6}$/.test(code),
      codesMatch: captured?.otp === code,
      redirectedTo: page.url(),
      stored,
      consoleErrors: errors,
    },
    null,
    2
  )
);
await browser.close();
