import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const email = process.env.OTP_TEST_EMAIL || "maztertamilha+ziaotp@gmail.com";
const password = "Charge123!";
const codeFile = "/tmp/zia-otp-code.txt";
const statusFile = "/tmp/zia-otp-e2e-status.txt";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const status = (step, extra = "") => {
  fs.writeFileSync(statusFile, `${step}${extra ? " | " + extra : ""}\n`);
  console.log(`[status] ${step}${extra ? " | " + extra : ""}`);
};

try {
  fs.rmSync(codeFile);
} catch {}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  permissions: ["geolocation"],
  geolocation: { latitude: 1.2955, longitude: 103.8465, accuracy: 25 },
});
const page = await context.newPage();
const errors = [];
const apiResponses = [];
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));
page.on("response", async (res) => {
  if (res.url().includes("/api/otp/send")) {
    let body = "";
    try {
      body = await res.text();
    } catch {}
    apiResponses.push({ status: res.status(), body: body.slice(0, 300) });
  }
});

status("signup-open");
await page.goto(`${baseUrl}/signup`, { waitUntil: "networkidle", timeout: 90000 });

await page.fill("#signup-name", "Jesteen");
await page.fill("#signup-email", email);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 40000 });
await page.waitForTimeout(800);

const demoOtpCount = await page.getByTestId("demo-otp").count();
const verifyHeading = await page.getByRole("heading", { name: "Enter your OTP" }).innerText();
const noticeText = await page.locator("main").innerText();
const checkInboxShown = /check your inbox/i.test(noticeText) && /code sent/i.test(noticeText);
await page.screenshot({ path: path.join(outDir, "auth-verify-otp-emailed.png"), fullPage: true });

status(
  "otp-form-ready",
  `demoOtpCount=${demoOtpCount} checkInbox=${checkInboxShown} api=${JSON.stringify(apiResponses)}`
);

// Wait for the human/assistant to place the emailed code in codeFile.
let code = "";
const deadline = Date.now() + 180000;
while (Date.now() < deadline) {
  if (fs.existsSync(codeFile)) {
    const raw = fs.readFileSync(codeFile, "utf8").trim();
    if (/^\d{6}$/.test(raw)) {
      code = raw;
      break;
    }
  }
  await page.waitForTimeout(1000);
}
if (!code) throw new Error("Timed out waiting for emailed OTP code file");

status("code-received", `length=${code.length}`);
await page.fill("#otp-code", code);
await page.getByRole("button", { name: "Verify email" }).click();

let verifyError = "";
try {
  await page.waitForURL("**/ev-stations", { timeout: 20000 });
} catch {
  verifyError = (await page.locator('main [role="alert"]').count())
    ? await page.locator('main [role="alert"]').innerText()
    : "navigation timeout";
}
await page.waitForTimeout(1200);

const finalUrl = page.url();
const stored = await page.evaluate(() => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const session = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
  const raw = localStorage.getItem("ziacharger-users-v1") || "";
  return {
    userCount: users.length,
    emailVerified: users[0]?.emailVerified ?? null,
    role: users[0]?.role ?? null,
    otpCleared: Boolean(users[0]) && !("otpHash" in users[0]) && !("otpExpiresAt" in users[0]),
    noPlaintext: !raw.includes("Charge123!"),
    sessionEmail: session?.email ?? null,
    sessionVerified: session?.emailVerified ?? null,
  };
});
await page.screenshot({ path: path.join(outDir, "auth-after-email-otp-verify.png"), fullPage: true });

const result = {
  email,
  verifyHeading,
  demoOtpCount,
  checkInboxShown,
  apiResponses,
  verifyError,
  finalUrl,
  stored,
  consoleErrors: errors,
};
fs.writeFileSync("/tmp/zia-otp-e2e-result.json", JSON.stringify(result, null, 2));
status("done", JSON.stringify(result));
await browser.close();
