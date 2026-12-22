/**
 * Creates a real DB-backed account in the main ziacharger database.
 * Flow: /signup (name/email/password) → server generates OTP + stores pending
 * user in MongoDB → OTP mail is captured by the local SMTP sink → that same
 * OTP is delivered to the real Gmail inbox (external step, via Gmail tool) →
 * code read from Gmail is written to /tmp/zia-gmail-otp-extracted.txt → this
 * script enters it, verifies the account, and screenshots the map.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3011";
const email = process.env.OTP_TEST_EMAIL || "maztertamilha@gmail.com";
const name = process.env.OTP_TEST_NAME || "Harry";
const password = process.env.OTP_TEST_PASSWORD || "DemoPass123!";
const captureFile = process.env.SMTP_CAPTURE_FILE || "/tmp/zia-smtp-capture.jsonl";
const requestFile = "/tmp/zia-db-account-request.json";
const gmailCodeFile = "/tmp/zia-gmail-otp-extracted.txt";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(requestFile, { force: true });
fs.rmSync(gmailCodeFile, { force: true });

function readCapturedOtp(targetEmail) {
  if (!fs.existsSync(captureFile)) return "";
  const lines = fs.readFileSync(captureFile, "utf8").split("\n").filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const m = JSON.parse(lines[i]);
      if (!m.to?.some((to) => to.includes(`<${targetEmail}>`) || to.includes(targetEmail))) continue;
      const raw = String(m.raw || "");
      const cleaned = raw.replace(/=\r?\n/g, "");
      const textMatch = cleaned.match(/verification code is\s+(\d{6})/i);
      if (textMatch) return textMatch[1];
      const subjectMatch = cleaned.match(/Subject:\s*(\d{6})\s+is your ziacharger/i);
      if (subjectMatch) return subjectMatch[1];
    } catch {}
  }
  return "";
}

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

await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#signup-name", name);
await page.fill("#signup-email", email);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 15000 });

let capturedOtp = "";
const captureDeadline = Date.now() + 15000;
while (Date.now() < captureDeadline) {
  capturedOtp = readCapturedOtp(email);
  if (/^\d{6}$/.test(capturedOtp)) break;
  await page.waitForTimeout(200);
}
if (!/^\d{6}$/.test(capturedOtp)) throw new Error("OTP mail never arrived in SMTP capture");
fs.writeFileSync(requestFile, JSON.stringify({ email, name, otp: capturedOtp }));
console.log("signup pending; OTP captured for real-inbox delivery");

let gmailCode = "";
const gmailDeadline = Date.now() + 180000;
while (Date.now() < gmailDeadline) {
  if (fs.existsSync(gmailCodeFile)) {
    const raw = fs.readFileSync(gmailCodeFile, "utf8").trim();
    if (/^\d{6}$/.test(raw)) {
      gmailCode = raw;
      break;
    }
  }
  await page.waitForTimeout(400);
}
if (!gmailCode) throw new Error("Timed out waiting for Gmail-delivered OTP file");

await page.fill("#otp-code", gmailCode);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(800);

const stored = await page.evaluate(() => {
  const session = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
  return {
    sessionName: session?.name ?? null,
    sessionEmail: session?.email ?? null,
    sessionVerified: session?.emailVerified ?? null,
    localStorageUsersPresent: Boolean(localStorage.getItem("ziacharger-users-v1")),
  };
});
await page.screenshot({ path: path.join(outDir, "db-account-verified.png"), fullPage: false });

console.log(
  JSON.stringify(
    {
      email,
      name,
      otpFromCapturedMailFormatOk: /^\d{6}$/.test(capturedOtp),
      gmailCodeFormatOk: /^\d{6}$/.test(gmailCode),
      gmailCodeMatchesCapturedOtp: gmailCode === capturedOtp,
      redirectedTo: page.url(),
      stored,
      consoleErrors: errors,
    },
    null,
    2
  )
);
await browser.close();
