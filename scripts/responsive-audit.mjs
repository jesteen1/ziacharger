import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:3010";
const outDir = path.resolve(process.cwd(), "screenshots", "responsive");
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { name: "phone-360", width: 360, height: 800 },
  { name: "phone-390", width: 390, height: 844 },
  { name: "ipad-768", width: 768, height: 1024 },
  { name: "ipad-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
];

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const results = [];

for (const vp of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    isMobile: vp.width < 600,
    hasTouch: vp.width < 1024,
    permissions: ["geolocation"],
    geolocation: { latitude: 1.2955, longitude: 103.8465, accuracy: 25 },
  });

// The customer app now requires a logged-in user — set a demo session for these checks.
await context.addInitScript(() => {
  try {
    if (!localStorage.getItem("ziacharger-session-v1")) {
      localStorage.setItem(
        "ziacharger-session-v1",
        JSON.stringify({
          id: "audit_user",
          name: "Audit User",
          email: "audit@ziacharger.test",
          role: "user",
          emailVerified: true,
          createdAt: new Date().toISOString(),
        })
      );
    }
  } catch {}
});
  const page = await context.newPage();
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(String(err)));

  const overflowProbe = () =>
    page.evaluate(() => {
      const doc = document.documentElement;
      const vw = window.innerWidth;
      const offenders = [];
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > vw + 1 || r.left < -1) {
          offenders.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.getAttribute("class") || "").slice(0, 120),
            right: Math.round(r.right),
            left: Math.round(r.left),
            width: Math.round(r.width),
          });
        }
      }
      return {
        viewportWidth: vw,
        scrollWidth: doc.scrollWidth,
        hasHorizontalOverflow: doc.scrollWidth > vw + 1,
        offenders: offenders.slice(0, 8),
      };
    });

  // Home page
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(800);
  const homeOverflow = await overflowProbe();
  await page.screenshot({
    path: path.join(outDir, `home-${vp.name}.png`),
    fullPage: true,
  });

  // EV stations page
  await page.goto(`${baseUrl}/ev-stations`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForSelector(".leaflet-container", { timeout: 30000 });
  await page.waitForTimeout(1200);

  // Try to enable GPS so the GPS-active UI state is also audited on every viewport.
  const gpsBtn = page.getByRole("button", { name: /Enable Live GPS/i });
  if (await gpsBtn.count()) {
    await gpsBtn.first().click();
    await page.waitForTimeout(1500);
  }

  const stationsOverflow = await overflowProbe();
  await page.screenshot({
    path: path.join(outDir, `stations-${vp.name}.png`),
    fullPage: true,
  });
  // Viewport-only shot (first screen) for quick review.
  await page.screenshot({
    path: path.join(outDir, `stations-${vp.name}-top.png`),
    fullPage: false,
  });

  results.push({
    viewport: vp.name,
    homeOverflow,
    stationsOverflow,
    errors,
  });

  await context.close();
}

fs.writeFileSync(
  path.join(outDir, "audit.json"),
  JSON.stringify(results, null, 2)
);

for (const r of results) {
  console.log(
    `${r.viewport}: homeOverflow=${r.homeOverflow.hasHorizontalOverflow} stationsOverflow=${r.stationsOverflow.hasHorizontalOverflow} errors=${r.errors.length}`
  );
  if (r.homeOverflow.hasHorizontalOverflow) console.log("  home offenders:", JSON.stringify(r.homeOverflow.offenders.slice(0, 3)));
  if (r.stationsOverflow.hasHorizontalOverflow) console.log("  stations offenders:", JSON.stringify(r.stationsOverflow.offenders.slice(0, 3)));
}

await browser.close();
