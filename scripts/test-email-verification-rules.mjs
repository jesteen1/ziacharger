import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const password = "DemoPass123!";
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

const sends = [];
await page.route("**/api/otp/send", async (route) => {
  let body = {};
  try {
    body = JSON.parse(route.request().postData() || "{}");
  } catch {}
  sends.push({ email: body.email, otp: body.otp });
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ sent: true }),
  });
});
const countFor = (email) => sends.filter((s) => s.email === email).length;
const lastOtpFor = (email) =>
  [...sends].reverse().find((s) => s.email === email)?.otp ?? "";
async function waitForSends(email, n) {
  for (let i = 0; i < 80; i += 1) {
    if (countFor(email) >= n) return true;
    await page.waitForTimeout(100);
  }
  return false;
}
async function readUsers() {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]")
  );
}
async function submitSignup(name, email) {
  await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.fill("#signup-name", name);
  await page.fill("#signup-email", email);
  await page.fill("#signup-password", password);
  await page.fill("#signup-confirm", password);
  await page.getByRole("button", { name: "Create account" }).click();
}
const checks = {};

// ---- 1) fake/disposable email domains rejected ----------------------------
await page.goto(`${baseUrl}/signup`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.evaluate(() => {
  localStorage.removeItem("ziacharger-users-v1");
  localStorage.removeItem("ziacharger-session-v1");
});
await page.reload({ waitUntil: "domcontentloaded" });
await submitSignup("Fake Tester", "fake.tester@test.local");
await page.waitForSelector('main [role="alert"]', { timeout: 10000 });
const fakeErr1 = await page.locator('main [role="alert"]').innerText();
const usersAfterFake1 = await readUsers();
await page.fill("#signup-email", "fake.tester@mailinator.com");
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForTimeout(400);
const fakeErr2 = await page.locator('main [role="alert"]').innerText();
checks.fakeDomainsBlocked = {
  testLocalBlocked: /fake, test or temporary/i.test(fakeErr1),
  mailinatorBlocked: /fake, test or temporary/i.test(fakeErr2),
  noUserCreated: usersAfterFake1.length === 0,
};

// ---- 2) valid signup → pending 2h window, 10m OTP -------------------------
const EMAIL_A = "rules.tester@ziacharger.app";
await submitSignup("Rules Tester", EMAIL_A);
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });
const beforeA = Date.now();
const usersA = await readUsers();
const recA = usersA.find((u) => u.email === EMAIL_A);
const formText = await page.locator("main").innerText();
checks.signupPending = {
  userExists: Boolean(recA),
  emailVerified: recA?.emailVerified,
  pendingWindowOk:
    typeof recA?.verificationExpiresAt === "number" &&
    recA.verificationExpiresAt > beforeA + 1.9 * 60 * 60 * 1000 &&
    recA.verificationExpiresAt < beforeA + 2.1 * 60 * 60 * 1000,
  otpWindowOk:
    typeof recA?.otpExpiresAt === "number" &&
    recA.otpExpiresAt > beforeA + 9 * 60 * 1000 &&
    recA.otpExpiresAt < beforeA + 11 * 60 * 1000,
  hasOtpHash: typeof recA?.otpHash === "string" && recA.otpHash.startsWith("$2"),
  sessionAbsent: await page.evaluate(() => !localStorage.getItem("ziacharger-session-v1")),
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
const otpA = lastOtpFor(EMAIL_A);
await page.evaluate((email) => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const u = users.find((x) => x.email === email);
  u.otpExpiresAt = Date.now() - 1000;
  localStorage.setItem("ziacharger-users-v1", JSON.stringify(users));
}, EMAIL_A);
await page.fill("#otp-code", otpA);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForSelector('main [role="alert"]', { timeout: 10000 });
const otpExpiredErr = await page.locator('main [role="alert"]').innerText();
const usersAfterOtpExpiry = await readUsers();
const recAfterExpiry = usersAfterOtpExpiry.find((u) => u.email === EMAIL_A);
checks.otpExpiry = {
  errorShown: /OTP expired after 10 minutes/i.test(otpExpiredErr),
  otpDeleted: recAfterExpiry && !("otpHash" in recAfterExpiry) && !("otpExpiresAt" in recAfterExpiry),
  stillUnverified: recAfterExpiry?.emailVerified === false,
};
const resendBefore = countFor(EMAIL_A);
await page.getByRole("button", { name: "Resend code" }).click();
await waitForSends(EMAIL_A, resendBefore + 1);
await page.waitForTimeout(300);
const newOtpA = lastOtpFor(EMAIL_A);
const recResent = (await readUsers()).find((u) => u.email === EMAIL_A);
checks.resendFreshOtp = {
  sentNewOtp: countFor(EMAIL_A) === resendBefore + 1 && newOtpA !== otpA,
  freshOtpWindowOk:
    typeof recResent?.otpExpiresAt === "number" &&
    recResent.otpExpiresAt > Date.now() + 8 * 60 * 1000,
};
await page.fill("#otp-code", newOtpA);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(600);
const recVerified = (await readUsers()).find((u) => u.email === EMAIL_A);
checks.verifiedKept = {
  emailVerified: recVerified?.emailVerified === true,
  pendingExpiryCleared: !("verificationExpiresAt" in (recVerified || {})),
  otpCleared: !("otpHash" in (recVerified || {})),
  sessionVerified: await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
    return s?.emailVerified === true && s?.email === "rules.tester@ziacharger.app";
  }),
};
await page.getByRole("button", { name: "Log out" }).click();
await page.waitForTimeout(400);

// ---- 4) unverified login within 2h → auto OTP sent, OTP screen -------------
const EMAIL_B = "login.pending@ziacharger.app";
await submitSignup("Pending Login", EMAIL_B);
await page.waitForSelector("#otp-code", { timeout: 30000 });
const sendsBeforeLoginB = countFor(EMAIL_B);
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_B);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });
await waitForSends(EMAIL_B, sendsBeforeLoginB + 1);
const recB = (await readUsers()).find((u) => u.email === EMAIL_B);
const loginOtpFormText = await page.locator("main").innerText();
checks.unverifiedLogin = {
  showedOtpForm: /Enter your OTP/i.test(loginOtpFormText),
  autoSentFreshOtp: countFor(EMAIL_B) === sendsBeforeLoginB + 1,
  newOtpWindowOk:
    typeof recB?.otpExpiresAt === "number" &&
    recB.otpExpiresAt > Date.now() + 8 * 60 * 1000,
  sessionAbsent: await page.evaluate(() => !localStorage.getItem("ziacharger-session-v1")),
  lockedNoteShown: /Verify to enter/i.test(loginOtpFormText),
};

// ---- 5) 2-hour pending expiry → user deleted, common message, no OTP ------
const EMAIL_C = "expiry.tester@ziacharger.app";
await submitSignup("Expiry Tester", EMAIL_C);
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.evaluate((email) => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const u = users.find((x) => x.email === email);
  u.verificationExpiresAt = Date.now() - 1000;
  localStorage.setItem("ziacharger-users-v1", JSON.stringify(users));
}, EMAIL_C);
const sendsBeforeExpiredLogin = countFor(EMAIL_C);
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_C);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page
  .waitForFunction(() => document.body.innerText.includes("not registered in our network"), null, {
    timeout: 10000,
  })
  .catch(() => {});
const expiredLoginErr = await page.locator('main [role="alert"]').first().innerText().catch(() => "");
const usersAfterPendingExpiry = await readUsers();
checks.pendingExpiry = {
  commonMessageShown: /This email is not registered in our network\. Please sign up first\./i.test(expiredLoginErr),
  noOtpSent: countFor(EMAIL_C) === sendsBeforeExpiredLogin,
  pendingUserDeleted: !usersAfterPendingExpiry.some((u) => u.email === EMAIL_C),
  noOtpForm: (await page.locator("#otp-code").count()) === 0,
};

// resubmitting the same email after expiry works (new 2h window)
await submitSignup("Expiry Tester", EMAIL_C);
await page.waitForSelector("#otp-code", { timeout: 30000 });
const recCNew = (await readUsers()).find((u) => u.email === EMAIL_C);
checks.signupAgainAfterExpiry = {
  created: Boolean(recCNew),
  pendingWindowOk:
    typeof recCNew?.verificationExpiresAt === "number" &&
    recCNew.verificationExpiresAt > Date.now() + 1.9 * 60 * 60 * 1000,
};

// ---- 6) never-signed-up email → same common message, no OTP ---------------
const EMAIL_NEVER = "never.signed@ziacharger.app";
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.fill("#login-email", EMAIL_NEVER);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page
  .waitForFunction(() => document.body.innerText.includes("not registered in our network"), null, {
    timeout: 10000,
  })
  .catch(() => {});
const neverErr = await page.locator('main [role="alert"]').first().innerText().catch(() => "");
checks.neverSignedUp = {
  commonMessageShown: /This email is not registered in our network\. Please sign up first\./i.test(neverErr),
  noOtpSent: countFor(EMAIL_NEVER) === 0,
};

console.log(JSON.stringify({ checks, consoleErrors: errors }, null, 2));
await browser.close();
