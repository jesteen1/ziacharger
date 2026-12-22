/**
 * MongoDB-backed auth E2E (run against a server with SMTP capture enabled):
 *
 *   PORT=3011 SMTP_HOST=127.0.0.1 SMTP_PORT=2526 SMTP_SECURE=false SMTP_AUTH=off \
 *     MONGODB_DB=ziacharger_auth_test npm start
 *   MONGODB_DB=ziacharger_auth_test node --env-file=.env scripts/test-auth-db.mjs
 *
 * The app server sends OTP mail to the local SMTP capture file; this script
 * extracts the code from the captured email (never from the UI), enters it in
 * the browser, and checks the MongoDB `users` collection directly.
 */
import { chromium } from "playwright";
import { MongoClient } from "mongodb";
import fs from "node:fs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3011";
const captureFile = process.env.SMTP_CAPTURE_FILE || "/tmp/zia-smtp-capture.jsonl";
const dbName = process.env.MONGODB_DB || "ziacharger_auth_test";
const password = "DemoPass123!";

const EMAIL_A = "rules.tester@ziacharger.app";
const EMAIL_B = "login.pending@ziacharger.app";
const EMAIL_C = "expiry.tester@ziacharger.app";
const EMAIL_NEVER = "never.signed@ziacharger.app";
const EMAIL_FAKE_1 = "fake.tester@test.local";
const EMAIL_FAKE_2 = "fake.tester@mailinator.com";
const TEST_EMAILS = [EMAIL_A, EMAIL_B, EMAIL_C, EMAIL_NEVER, EMAIL_FAKE_1, EMAIL_FAKE_2];

const mongo = new MongoClient(process.env.MONGODB_URL || "");
await mongo.connect();
const db = mongo.db(dbName);
const users = db.collection("users");
const getUser = (email) => users.findOne({ email });
const cleanup = () => users.deleteMany({ email: { $in: TEST_EMAILS } });
await cleanup();
// Start from an empty capture file so each run reads only its own OTP mails.
fs.writeFileSync(captureFile, "");

function mailMessages(email) {
  if (!fs.existsSync(captureFile)) return [];
  return fs
    .readFileSync(captureFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((m) => m.to?.some((to) => to.includes(`<${email}>`) || to.includes(email)));
}

function extractOtp(raw) {
  const cleaned = raw.replace(/=\r?\n/g, "");
  const textMatch = cleaned.match(/verification code is\s+(\d{6})/i);
  if (textMatch) return textMatch[1];
  const subjectMatch = cleaned.match(/Subject:\s*(\d{6})\s+is your ziacharger/i);
  return subjectMatch ? subjectMatch[1] : "";
}

async function waitForMail(email, count, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const list = mailMessages(email);
    if (list.length >= count) return list;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${count} OTP mail(s) to ${email}`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => consoleErrors.push(String(err)));

async function submitSignup(name, email) {
  await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.fill("#signup-name", name);
  await page.fill("#signup-email", email);
  await page.fill("#signup-password", password);
  await page.fill("#signup-confirm", password);
  await page.getByRole("button", { name: "Create account" }).click();
}

async function waitForAlertText(pattern, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let last = "";
  while (Date.now() < deadline) {
    const alerts = page.locator('main [role="alert"]');
    const n = await alerts.count();
    for (let i = 0; i < n; i += 1) {
      const t = await alerts.nth(i).innerText().catch(() => "");
      if (t) last = t;
      if (pattern.test(t)) return t;
    }
    await page.waitForTimeout(120);
  }
  return last;
}

const checks = {};

// ---- 0) login page shows active auth state --------------------------------
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForSelector('[data-testid="auth-backend-state"]', { timeout: 15000 });
await page
  .waitForFunction(
    () =>
      document
        .querySelector('[data-testid="auth-backend-state"]')
        ?.getAttribute("data-backend") !== "checking",
    null,
    { timeout: 15000 }
  )
  .catch(() => {});
const loginPageState = await page
  .locator('[data-testid="auth-backend-state"]')
  .innerText()
  .catch(() => "");
checks.loginPageState = {
  badge: loginPageState.trim(),
  mongodbShown: /MongoDB backend/i.test(loginPageState),
  loginCardNoteOk: /users\s+collection/i.test(await page.locator("main").innerText()),
};

// ---- 1) fake/disposable email domains rejected ----------------------------
await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#signup-name", "Fake Tester");
await page.fill("#signup-email", EMAIL_FAKE_1);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
const fakeErr1 = await waitForAlertText(/fake, test or temporary/i);
await page.fill("#signup-email", EMAIL_FAKE_2);
await page.getByRole("button", { name: "Create account" }).click();
const fakeErr2 = await waitForAlertText(/fake, test or temporary/i);
checks.fakeDomainsBlocked = {
  testLocalBlocked: /fake, test or temporary/i.test(fakeErr1),
  mailinatorBlocked: /fake, test or temporary/i.test(fakeErr2),
  noUserCreated: !(await getUser(EMAIL_FAKE_1)) && !(await getUser(EMAIL_FAKE_2)),
};

// ---- 2) valid signup → MongoDB pending doc, 2h window, 10m OTP -----------
await submitSignup("Rules Tester", EMAIL_A);
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 15000 });
const beforeA = Date.now();
const mailA = await waitForMail(EMAIL_A, 1);
const otpA = extractOtp(mailA[0].raw);
const recA = await getUser(EMAIL_A);
const formText = await page.locator("main").innerText();
checks.signupPending = {
  dbUserExists: Boolean(recA),
  emailUnverified: recA?.emailVerified === false,
  pendingWindowOk:
    typeof recA?.verificationExpiresAt === "number" &&
    recA.verificationExpiresAt > beforeA + 1.9 * 60 * 60 * 1000 &&
    recA.verificationExpiresAt < beforeA + 2.1 * 60 * 60 * 1000,
  otpWindowOk:
    typeof recA?.otpExpiresAt === "number" &&
    recA.otpExpiresAt > beforeA + 9 * 60 * 1000 &&
    recA.otpExpiresAt < beforeA + 11 * 60 * 1000,
  hasOtpHash: typeof recA?.otpHash === "string" && recA.otpHash.startsWith("$2"),
  hasBcryptPassword: typeof recA?.passwordHash === "string" && recA.passwordHash.startsWith("$2"),
  mailDeliveredToCapture: /^\d{6}$/.test(otpA),
  sessionAbsentInBrowser: await page.evaluate(() => !localStorage.getItem("ziacharger-session-v1")),
  localStorageUsersAbsent: await page.evaluate(() => !localStorage.getItem("ziacharger-users-v1")),
  lockedNoteShown: /Verify to enter/i.test(formText) && /2 hours/i.test(formText) && /10 minutes/i.test(formText),
};

// locked site in another tab while unverified: no map/data
const gatePage = await context.newPage();
await gatePage.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded", timeout: 90000 });
await gatePage.waitForTimeout(600);
const gateText = await gatePage.locator("main").innerText();
checks.pendingCannotEnterSite =
  /Log in to use the charger map/i.test(gateText) &&
  (await gatePage.locator(".leaflet-container").count()) === 0;
await gatePage.close();

// ---- 3) OTP expires after 10 min → deleted; Resend gives a fresh OTP ------
await users.updateOne({ email: EMAIL_A }, { $set: { otpExpiresAt: Date.now() - 1000 } });
await page.fill("#otp-code", otpA);
await page.getByRole("button", { name: "Verify email" }).click();
const otpExpiredErr = await waitForAlertText(/OTP expired after 10 minutes/i);
const recAfterExpiry = await getUser(EMAIL_A);
checks.otpExpiry = {
  errorShown: /OTP expired after 10 minutes/i.test(otpExpiredErr),
  otpDeleted: recAfterExpiry && !("otpHash" in recAfterExpiry) && !("otpExpiresAt" in recAfterExpiry),
  stillUnverified: recAfterExpiry?.emailVerified === false,
};

await page.getByRole("button", { name: "Resend code" }).click();
const mailA2 = await waitForMail(EMAIL_A, 2);
const newOtpA = extractOtp(mailA2[1].raw);
const recResent = await getUser(EMAIL_A);
checks.resendFreshOtp = {
  sentNewOtp: mailA2.length === 2 && /^\d{6}$/.test(newOtpA) && newOtpA !== otpA,
  freshOtpWindowOk:
    typeof recResent?.otpExpiresAt === "number" &&
    recResent.otpExpiresAt > Date.now() + 8 * 60 * 1000,
};
await page.fill("#otp-code", newOtpA);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(600);
const recVerified = await getUser(EMAIL_A);
checks.verifiedKept = {
  emailVerified: recVerified?.emailVerified === true,
  pendingExpiryCleared: !("verificationExpiresAt" in (recVerified || {})),
  otpCleared: !("otpHash" in (recVerified || {})),
  otpExpiredAtCleared: !("otpExpiresAt" in (recVerified || {})),
  sessionVerified: await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
    return s?.emailVerified === true && s?.email === "rules.tester@ziacharger.app";
  }),
};
await page.getByRole("button", { name: "Log out" }).click();
await page.waitForTimeout(400);

// ---- 4) unverified login within 2h → auto OTP sent, OTP screen -------------
await submitSignup("Pending Login", EMAIL_B);
await page.waitForSelector("#otp-code", { timeout: 30000 });
await waitForMail(EMAIL_B, 1);
const mailBCountBefore = mailMessages(EMAIL_B).length;
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_B);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 15000 });
const mailBAfter = await waitForMail(EMAIL_B, mailBCountBefore + 1);
const recB = await getUser(EMAIL_B);
const loginOtpFormText = await page.locator("main").innerText();
checks.unverifiedLogin = {
  showedOtpForm: /Enter your OTP/i.test(loginOtpFormText),
  autoSentFreshOtp: mailBAfter.length === mailBCountBefore + 1,
  newOtpWindowOk:
    typeof recB?.otpExpiresAt === "number" &&
    recB.otpExpiresAt > Date.now() + 8 * 60 * 1000,
  sessionAbsent: await page.evaluate(() => !localStorage.getItem("ziacharger-session-v1")),
  lockedNoteShown: /Verify to enter/i.test(loginOtpFormText),
};

// ---- 5) 2-hour pending expiry → DB user deleted, common message, no OTP ----
await submitSignup("Expiry Tester", EMAIL_C);
await page.waitForSelector("#otp-code", { timeout: 30000 });
await waitForMail(EMAIL_C, 1);
await users.updateOne({ email: EMAIL_C }, { $set: { verificationExpiresAt: Date.now() - 1000 } });
const mailCCountBefore = mailMessages(EMAIL_C).length;
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_C);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
const expiredLoginErr = await waitForAlertText(/not registered in our network/i);
const recCAfter = await getUser(EMAIL_C);
checks.pendingExpiry = {
  commonMessageShown: /This email is not registered in our network\. Please sign up first\./i.test(expiredLoginErr),
  noOtpSent: mailMessages(EMAIL_C).length === mailCCountBefore,
  pendingUserDeletedFromDb: !recCAfter,
  noOtpForm: (await page.locator("#otp-code").count()) === 0,
};

await submitSignup("Expiry Tester", EMAIL_C);
await page.waitForSelector("#otp-code", { timeout: 30000 });
const recCNew = await getUser(EMAIL_C);
checks.signupAgainAfterExpiry = {
  createdInDb: Boolean(recCNew),
  pendingWindowOk:
    typeof recCNew?.verificationExpiresAt === "number" &&
    recCNew.verificationExpiresAt > Date.now() + 1.9 * 60 * 60 * 1000,
};

// ---- 6) never-signed-up email → same common message, no OTP ----------------
const mailNeverBefore = mailMessages(EMAIL_NEVER).length;
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_NEVER);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
const neverErr = await waitForAlertText(/not registered in our network/i);
checks.neverSignedUp = {
  commonMessageShown: /This email is not registered in our network\. Please sign up first\./i.test(neverErr),
  noOtpSent: mailMessages(EMAIL_NEVER).length === mailNeverBefore,
};

// ---- 7) verified DB user logs in from a completely fresh browser context ---
const freshContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const freshPage = await freshContext.newPage();
const freshErrors = [];
freshPage.on("console", (m) => m.type() === "error" && freshErrors.push(m.text()));
freshPage.on("pageerror", (e) => freshErrors.push(String(e)));
await freshPage.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await freshPage.fill("#login-email", EMAIL_A);
await freshPage.fill("#login-password", password);
await freshPage.getByRole("button", { name: "Log in", exact: true }).click();
await freshPage.waitForURL("**/ev-stations", { timeout: 30000 });
await freshPage.waitForSelector(".leaflet-container", { timeout: 30000 });
await freshPage.waitForTimeout(500);
checks.freshBrowserLogin = {
  redirectedToMap: freshPage.url().endsWith("/ev-stations"),
  sessionEmail: await freshPage.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
    return s?.email ?? null;
  }),
  localStorageUsersAbsent: await freshPage.evaluate(() => !localStorage.getItem("ziacharger-users-v1")),
  consoleErrors: freshErrors,
};
await freshContext.close();

const allPassed = Object.values(checks).every((entry) =>
  Object.values(entry).every((value) => (typeof value === "boolean" ? value : true))
);
console.log(JSON.stringify({ allPassed, checks, consoleErrors }, null, 2));
await cleanup();
await browser.close();
await mongo.close();
process.exit(allPassed && consoleErrors.length === 0 ? 0 : 1);
