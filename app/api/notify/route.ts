import { NextResponse } from "next/server";
import { isMailConfigured, sendMail } from "@/app/api/mailer";
import { buildThankYouEmail } from "@/app/api/emailTemplates";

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

  const built = buildThankYouEmail({
    name,
    stationName,
    ticketId,
  });
  const result = await sendMail({
    to,
    subject: built.subject,
    text: built.text,
    html: built.html,
    attachments: built.attachments,
  });

  if (!result.sent) {
    return noStore({ sent: false, error: result.error ?? "Unable to send email. Please try again." }, 502);
  }
  return noStore({ sent: true });
}
