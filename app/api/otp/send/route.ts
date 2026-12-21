import { NextResponse } from "next/server";
import { isMailConfigured, sendMail } from "@/app/api/mailer";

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

  const safeName = escapeHtml(name);
  const result = await sendMail({
    to: email,
    subject: `${otp} is your ziacharger verification code`,
    text: `Hi ${name},\n\nYour ziacharger verification code is ${otp}.\nIt expires in 10 minutes.\n\nIf you didn't request this, you can ignore this email.\n\n— ziacharger`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;background:#0f172a;padding:24px;">
  <div style="max-width:480px;margin:0 auto;background:#111827;border:1px solid #1e293b;border-radius:16px;padding:28px;color:#e2e8f0;">
    <div style="font-size:12px;letter-spacing:1px;color:#34d399;font-weight:700;">ZIACHARGER</div>
    <h2 style="margin:8px 0 16px;color:#ffffff;">Verify your email</h2>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;margin:0 0 8px;">Hi ${safeName},</p>
    <p style="font-size:14px;line-height:1.6;color:#cbd5e1;margin:0 0 18px;">Your ziacharger verification code is:</p>
    <div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#34d399;background:#020617;border:1px solid #1e293b;border-radius:12px;padding:16px;text-align:center;">${otp}</div>
    <p style="font-size:12px;line-height:1.6;color:#94a3b8;margin:18px 0 0;">This code expires in 10 minutes. If you didn't request this, you can ignore this email.</p>
  </div>
</div>`,
  });

  if (!result.sent) {
    return noStore({ sent: false, error: result.error ?? "Unable to send email. Please try again." }, 502);
  }
  return noStore({ sent: true });
}
