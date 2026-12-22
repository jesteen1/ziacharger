import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(outDir, { recursive: true });

// Read the generated admin password locally (never printed).
const envFile = fs.readFileSync(path.join(process.cwd(), ".env"), "utf8");
const match = envFile.match(/^MAINTENANCE_PASS=(.+)$/m);
const adminPassword = match ? match[1].trim() : "";
if (!adminPassword) throw new Error("MAINTENANCE_PASS is missing in .env");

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

const maintEmail = "maint.tester@ziacharger.test";
const password = "MaintPass123!";

// Logged-out gates
await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.evaluate(() => {
  localStorage.removeItem("ziacharger-users-v1");
  localStorage.removeItem("ziacharger-session-v1");
  localStorage.removeItem("ziacharger-demo-v1");
});

await page.goto(`${baseUrl}/maintenance`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(500);
const consoleGateText = await page.locator("main").innerText();
const consoleGateShowsLogin = /Maintenance login required/i.test(consoleGateText);
await page.screenshot({ path: path.join(outDir, "maintenance-gate.png"), fullPage: true });

await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(500);
const mapGateText = await page.locator("main").innerText();
const mapGateShowsLogin = /Log in to use the charger map/i.test(mapGateText);

// Maintenance signup — wrong admin password rejected
await page.goto(`${baseUrl}/maintenance/signup`, {
  waitUntil: "networkidle",
  timeout: 90000,
});
const wrongApi = await page.evaluate(async () => {
  const res = await fetch("/api/auth/maintenance", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "definitely-wrong-password" }),
  });
  const data = await res.json();
  return { status: res.status, okFalseError: data.ok === false && Boolean(data.error) };
});
const wrongStatus = wrongApi.status;
const wrongApiError = wrongApi.okFalseError;

await page.fill("#maintenance-admin-password", "wrong-password-xyz");
await page.getByRole("button", { name: "Verify access password" }).click();
await page.waitForSelector('main [role="alert"]', { timeout: 10000 });
const wrongUiError = await page.locator('main [role="alert"]').innerText();
const signupFormLocked = (await page.locator("#maint-signup-name").count()) === 0;

// Correct admin password → step 2
await page.fill("#maintenance-admin-password", adminPassword);
await page.getByRole("button", { name: "Verify access password" }).click();
await page.waitForSelector("#maint-signup-name", { timeout: 15000 });
const step2Visible = await page.locator("#maint-signup-name").isVisible();
await page.screenshot({
  path: path.join(outDir, "maintenance-signup-step2.png"),
  fullPage: true,
});

await page.fill("#maint-signup-name", "Maint Tester");
await page.fill("#maint-signup-email", maintEmail);
await page.fill("#maint-signup-password", password);
await page.fill("#maint-signup-confirm", password);
await page.getByRole("button", { name: "Create maintenance account" }).click();
await page.waitForSelector("#otp-code", { timeout: 30000 });
await page.waitForSelector('[data-testid="email-sent-notice"]', { timeout: 10000 });

const otp = [...sends].reverse().find((s) => s.email === maintEmail)?.otp ?? "";
const demoOtpCount = await page.getByTestId("demo-otp").count();
const bodyText = await page.locator("body").innerText();
const otpShownOnScreen = otp ? bodyText.includes(otp) : false;

await page.fill("#otp-code", otp);
await page.getByRole("button", { name: "Verify email" }).click();
await page.waitForURL("**/maintenance", { timeout: 30000 });
await page.waitForSelector("h1", { timeout: 15000 });
await page.waitForTimeout(500);

const consoleHeading = await page.getByRole("heading", { level: 1 }).innerText();
const stored = await page.evaluate(() => {
  const users = JSON.parse(localStorage.getItem("ziacharger-users-v1") || "[]");
  const session = JSON.parse(localStorage.getItem("ziacharger-session-v1") || "null");
  const u = users.find((x) => x.email === "maint.tester@ziacharger.test") || {};
  return {
    role: u.role,
    emailVerified: u.emailVerified,
    sessionRole: session?.role,
    sessionEmail: session?.email,
  };
});

// A maintenance account must NOT see the customer portal (wrong-role error, no data)
await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(500);
const customerPortalText = await page.locator("main").innerText();
const wrongRoleBlocked =
  /Wrong role/i.test(customerPortalText) &&
  /Maintenance Console/i.test(customerPortalText) &&
  /customer portal/i.test(customerPortalText);
const customerPortalDataHidden =
  (await page.locator(".leaflet-container").count()) === 0 &&
  !/Central Delhi City EV Hub/.test(customerPortalText) &&
  !/STN-IN-/.test(customerPortalText) &&
  !/My Raised Tickets/.test(customerPortalText);
await page.screenshot({
  path: path.join(outDir, "customer-portal-wrong-role.png"),
  fullPage: true,
});

// Normal user cannot open the console
await page.evaluate(() => {
  localStorage.setItem(
    "ziacharger-session-v1",
    JSON.stringify({
      id: "normal_1",
      name: "Normal User",
      email: "normal@ziacharger.test",
      role: "user",
      emailVerified: true,
      createdAt: new Date().toISOString(),
    })
  );
});
await page.goto(`${baseUrl}/maintenance`, { waitUntil: "domcontentloaded", timeout: 90000 });
await page.waitForTimeout(500);
const normalUserGateText = await page.locator("main").innerText();
const normalUserBlocked = /Maintenance team access only/i.test(normalUserGateText);
const ticketListVisibleForNormalUser = /Tickets \(/i.test(normalUserGateText);
await page.screenshot({
  path: path.join(outDir, "maintenance-normal-user-blocked.png"),
  fullPage: true,
});

console.log(
  JSON.stringify(
    {
      consoleGateShowsLogin,
      mapGateShowsLogin,
      adminGate: {
        wrongStatus,
        wrongApiError,
        wrongUiError,
        signupFormLocked,
        step2Visible,
      },
      maintenanceSignup: {
        otpFormatOk: /^\d{6}$/.test(otp),
        demoOtpCount,
        otpShownOnScreen,
        redirectedToConsole: consoleHeading.length > 0,
        consoleHeading,
        stored,
      },
      maintenanceWrongRolePortal: {
        wrongRoleBlocked,
        customerPortalDataHidden,
      },
      normalUser: {
        blocked: normalUserBlocked,
        ticketListVisible: ticketListVisibleForNormalUser,
      },
      // The deliberately wrong admin-password requests log expected 401 resource errors.
      expected401ConsoleLogs: errors.filter((e) => /\b401\b/.test(e)).length,
      consoleErrors: errors.filter((e) => !/\b401\b/.test(e)),
    },
    null,
    2
  )
);

await browser.close();
