import { NextResponse } from "next/server";
import { isMailConfigured, sendMail } from "@/app/api/mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

type GlobalWithLimits = typeof globalThis & {
  __ziachargerNotifyBuckets?: Map<string, number[]>;
};
const g = globalThis as GlobalWithLimits;

function noStore<T>(payload: T, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isRateLimited(key: string): boolean {
  const now = Date.now();
  if (!g.__ziachargerNotifyBuckets) g.__ziachargerNotifyBuckets = new Map();
  const buckets = g.__ziachargerNotifyBuckets;
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    buckets.set(key, recent);
    return true;
  }
  recent.push(now);
  buckets.set(key, recent);
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Sends the automatic "thank you" email to the customer whose ticket was closed.
 * The in-app thank-you is stored on the ticket itself; this route is only the email part.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStore({ sent: false, error: "Invalid JSON body" }, 400);
  }

  const data = (body ?? {}) as {
    type?: unknown;
    to?: unknown;
    name?: unknown;
    stationName?: unknown;
    ticketId?: unknown;
  };

  if (data.type !== "ticket-closed") {
    return noStore({ sent: false, error: "Unsupported notification type" }, 400);
  }

  const to = typeof data.to === "string" ? data.to.trim().toLowerCase() : "";
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 80) : "there";
  const stationName =
    typeof data.stationName === "string" ? data.stationName.trim().slice(0, 120) : "your station";
  const ticketId =
    typeof data.ticketId === "string" ? data.ticketId.trim().slice(0, 40) : "";

  if (!EMAIL_RE.test(to)) return noStore({ sent: false, error: "Invalid email address" }, 400);

  if (!isMailConfigured()) {
    return noStore({ sent: false, error: "Email is not configured" }, 503);
  }

  if (isRateLimited(to)) {
    return noStore({ sent: false, error: "Too many emails requested. Try again later." }, 429);
  }

  const safeName = escapeHtml(name);
  const safeStation = escapeHtml(stationName);
  const safeTicket = escapeHtml(ticketId || "—");

  const result = await sendMail({
    to,
    subject: `Thank you for reporting the charger at ${stationName}`,
    text: `Hi ${name},\n\nThank you for reporting the problem at ${stationName}${ticketId ? ` (ticket ${ticketId})` : ""}.\nOur maintenance team has closed the ticket and the charger is back in service.\n\nYour report helped other drivers find a working charger.\n\n— ziacharger`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;background:#0f172a;padding:24px;">
  <div style="max-width:480px;margin:0 auto;background:#111827;border:1px solid #1e293b;border-radius:16px;padding:28px;color:#e2e8f0;">
    <div style="font-size:12px;letter-spacing:1px;color:#34d399;font-weight:700;">ZIACHARGER</div>
    <h2 style="margin:8px 0 16px;color:#ffffff;">Thank you for your report 🙌</h2>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;margin:0 0 8px;">Hi ${safeName},</p>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;margin:0 0 12px;">Thanks to your report, our maintenance team fixed the charger at <strong style="color:#ffffff;">${safeStation}</strong>.</p>
    <p style="font-size:13px;line-height:1.6;color:#94a3b8;margin:0 0 12px;">Ticket <strong style="color:#e2e8f0;">${safeTicket}</strong> is closed — the station is back in service. You helped other drivers find a working charger.</p>
    <p style="font-size:12px;line-height:1.6;color:#94a3b8;margin:18px 0 0;">— ziacharger</p>
  </div>
</div>`,
  });

  if (!result.sent) {
    return noStore({ sent: false, error: result.error ?? "Unable to send email. Please try again." }, 502);
  }
  return noStore({ sent: true });
}
