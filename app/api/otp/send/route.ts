import { NextResponse } from "next/server";
import { isMailConfigured, sendMail } from "@/app/api/mailer";
import { buildOtpEmail } from "../../emailTemplates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

type GlobalWithLimits = typeof globalThis & {
  __ziachargerOtpBuckets?: Map<string, number[]>;
};
const g = globalThis as GlobalWithLimits;

function noStore<T>(payload: T, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isRateLimited(email: string): boolean {
  const now = Date.now();
  if (!g.__ziachargerOtpBuckets) g.__ziachargerOtpBuckets = new Map();
  const buckets = g.__ziachargerOtpBuckets;
  const recent = (buckets.get(email) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    buckets.set(email, recent);
    return true;
  }
  recent.push(now);
  buckets.set(email, recent);
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStore({ sent: false, error: "Invalid JSON body" }, 400);
  }

  const data = (body ?? {}) as { email?: unknown; name?: unknown; otp?: unknown };
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 60) : "there";
  const otp = typeof data.otp === "string" ? data.otp.trim() : "";

  if (!EMAIL_RE.test(email)) return noStore({ sent: false, error: "Invalid email address" }, 400);
  if (!OTP_RE.test(otp)) return noStore({ sent: false, error: "Invalid OTP" }, 400);

  if (!isMailConfigured()) {
    return noStore({ sent: false, error: "Email is not configured" }, 503);
  }

  if (isRateLimited(email)) {
    return noStore({ sent: false, error: "Too many OTP emails requested. Try again later." }, 429);
  }

  const built = buildOtpEmail({ name, otp });
  const result = await sendMail({
    to: email,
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
