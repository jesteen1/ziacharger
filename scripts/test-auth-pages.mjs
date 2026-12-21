import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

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
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", (err) => errors.push(String(err)));

// SMTP is not reachable from this sandbox — intercept the OTP email request.
// The test reads the code from the request body; the UI must never display it.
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
const latestOtp = (email) =>
  [...sends].reverse().find((s) => s.email === email)?.otp ?? null;

async function waitForNewOtp(email, previous) {
  for (let i = 0; i < 80; i += 1) {
    const current = latestOtp(email);
    if (current && current !== previous) return current;
    await page.waitForTimeout(100);
  }
  return latestOtp(email);
}

const email = "jesteen.demo@ziacharger.app";
const emailB = "unverified.demo@ziacharger.app";
const password = "Charge123!";

const clearAuth = () =>
  page.evaluate(() => {
    localStorage.removeItem("ziacharger-users-v1");
    localStorage.removeItem("ziacharger-session-v1");
  });

// Fresh auth state
await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 90000 });
await clearAuth();
await page.reload({ waitUntil: "networkidle", timeout: 90000 });
await page.screenshot({ path: path.join(outDir, "auth-login.png"), fullPage: true });
const loginHeading = await page.getByRole("heading", { name: "Log in to ziacharger" }).innerText();

// Signup page
await page.goto(`${baseUrl}/signup`, { waitUntil: "networkidle", timeout: 90000 });
await page.screenshot({ path: path.join(outDir, "auth-signup.png"), fullPage: true });
const signupHeading = await page.getByRole("heading", { name: "Create your account" }).innerText();

// Validation: mismatched passwords
await page.fill("#signup-name", "Jesteen");
await page.fill("#signup-email", email);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", "Different123!");
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForTimeout(300);
const mismatchError = await page.locator('main [role="alert"]').innerText();

// Real signup → OTP step (account unverified, no session yet)
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });
await page.waitForTimeout(300);
const verifyHeading = await page.getByRole("heading", { name: "Enter your OTP" }).innerText();
const otpSignup = latestOtp(email);
const demoOtpCount = await page.getByTestId("demo-otp").count();
const bodyTextOtpStep = await page.locator("body").innerText();
const otpShownOnScreen = otpSignup ? bodyTextOtpStep.includes(otpSignup) : false;
const checkInboxNotice = await page.getByTestId("email-sent-notice").isVisible();
const afterSignupBeforeVerify = await page.evaluate(() => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  return {
    userCount: users.length,
    emailVerified: users[0]?.emailVerified,
    hasOtpHash: typeof users[0]?.otpHash === "string" && users[0].otpHash.startsWith("$2"),
    hasSession: Boolean(localStorage.getItem("ziacharger-session-v1")),
    role: users[0]?.role,
  };
});
await page.screenshot({ path: path.join(outDir, "auth-verify-otp.png"), fullPage: true });

// Wrong OTP
await page.fill("#otp-code", "000000");
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForTimeout(300);
const wrongOtpError = await page.locator('main [role="alert"]').innerText();

// Correct OTP → session + redirect
await page.fill("#otp-code", otpSignup);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(600);

const headerAfterVerify = (await page.locator("header").first().innerText()).replace(/\s+/g, " ");
const storedAfterVerify = await page.evaluate(() => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const session = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
  const raw = localStorage.getItem("ziacharger-users-v1") || "";
  const u = users[0] ?? {};
  return {
    role: u.role,
    emailVerified: u.emailVerified,
    bcryptPassword: typeof u.passwordHash === "string" && /^\$2[aby]\$10\$/.test(u.passwordHash),
    hashLength: u.passwordHash?.length ?? 0,
    otpCleared: !("otpHash" in u) && !("otpExpiresAt" in u),
    noPlaintext: !raw.includes("Charge123!"),
    sessionVerified: session?.emailVerified === true,
    sessionRole: session?.role,
  };
});

// Log out
await page.getByRole("button", { name: "Log out" }).click();
await page.waitForTimeout(400);
const headerAfterLogout = (await page.locator("header").first().innerText()).replace(/\s+/g, " ");

// Wrong password
await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 90000 });
await page.fill("#login-email", email);
await page.fill("#login-password", "WrongPass999");
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForTimeout(400);
const wrongPasswordError = await page.locator('main [role="alert"]').innerText();

// Correct password
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
await page.waitForTimeout(500);
const headerAfterLogin = (await page.locator("header").first().innerText()).replace(/\s+/g, " ");

// Already logged-in state on /login
await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 90000 });
const loggedInCard = (await page.locator("main").innerText()).includes("You're logged in");
await page.screenshot({ path: path.join(outDir, "auth-login-signed-in.png"), fullPage: true });

// Unverified account tries to log in → OTP verification is offered inline
await page.evaluate(() => localStorage.removeItem("ziacharger-session-v1"));
await page.goto(`${baseUrl}/signup`, { waitUntil: "networkidle", timeout: 90000 });
await page.fill("#signup-name", "Unverified User");
await page.fill("#signup-email", emailB);
await page.fill("#signup-password", password);
await page.fill("#signup-confirm", password);
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });

await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 90000 });
await page.fill("#login-email", emailB);
await page.fill("#login-password", password);
await page.getByRole("button", { name: "Log in", exact: true }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });
await page.waitForTimeout(300);
const unverifiedLoginShowsOtp = await page.getByRole("heading", { name: "Enter your OTP" }).isVisible();
const otpB = latestOtp(emailB);

// Resend code generates a new challenge (still a valid 6-digit code)
await page.getByRole("button", { name: "Resend code" }).click();
const otpBResent = await waitForNewOtp(emailB, otpB);
await page.waitForTimeout(300);
const resendOk = /^\d{6}$/.test(otpBResent ?? "");
const resendNoticeVisible = await page.getByTestId("email-sent-notice").isVisible();
const bodyTextResend = await page.locator("body").innerText();
const resendOtpShownOnScreen = otpBResent ? bodyTextResend.includes(otpBResent) : false;

await page.fill("#otp-code", otpBResent);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/ev-stations", { timeout: 30000 });
await page.waitForSelector(".leaflet-container", { timeout: 30000 });
const unverifiedLoginFlowOk = page.url().endsWith("/ev-stations");

// Mobile overflow checks for login + signup
await page.setViewportSize({ width: 390, height: 844 });
const mobileOverflow = {};
for (const route of ["login", "signup"]) {
  await page.evaluate(() => localStorage.removeItem("ziacharger-session-v1"));
  await page.goto(`${baseUrl}/${route}`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(300);
  mobileOverflow[route] = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
}
await page.screenshot({ path: path.join(outDir, "auth-signup-phone.png"), fullPage: false });

console.log(
  JSON.stringify(
    {
      loginHeading,
      signupHeading,
      mismatchError,
      verifyHeading,
      emailOnly: {
        demoOtpElementCount: demoOtpCount,
        checkInboxNotice,
        otpShownOnScreen,
        resendNoticeVisible,
        resendOtpShownOnScreen,
        otpFormatOk: /^\d{6}$/.test(otpSignup ?? ""),
        resendOk,
        otpChanged: otpB !== otpBResent,
      },
      afterSignupBeforeVerify,
      wrongOtpError,
      headerAfterVerify,
      storedAfterVerify,
      headerAfterLogout,
      wrongPasswordError,
      headerAfterLogin,
      loggedInCard,
      unverifiedLogin: {
        showsOtp: unverifiedLoginShowsOtp,
        flowOk: unverifiedLoginFlowOk,
      },
      mobileOverflow,
      consoleErrors: errors,
    },
    null,
    2
  )
);

await browser.close();
