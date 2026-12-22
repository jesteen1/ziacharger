import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

type GlobalWithLimits = typeof globalThis & {
  __ziachargerAdminBuckets?: Map<string, number[]>;
};
const g = globalThis as GlobalWithLimits;

function noStore<T>(payload: T, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return request.headers.get("x-real-ip") ?? "local";
}

function isRateLimited(key: string): boolean {
  const now = Date.now();
  if (!g.__ziachargerAdminBuckets) g.__ziachargerAdminBuckets = new Map();
  const buckets = g.__ziachargerAdminBuckets;
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    buckets.set(key, recent);
    return true;
  }
  recent.push(now);
  buckets.set(key, recent);
  return false;
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Gate for the maintenance-team signup page. Compares the submitted admin
 * password with MAINTENANCE_PASS from the server env (timing-safe). Returns
 * only { ok: true/false } — the password never reaches the browser bundle.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStore({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const password =
    typeof (body as { password?: unknown })?.password === "string"
      ? (body as { password: string }).password
      : "";

  const expected = process.env.MAINTENANCE_PASS;
  if (!expected) {
    return noStore({ ok: false, error: "Maintenance signup is not configured" }, 503);
  }

  if (isRateLimited(clientKey(request))) {
    return noStore({ ok: false, error: "Too many attempts. Try again in 10 minutes." }, 429);
  }

  if (!password || password.length > 500) {
    return noStore({ ok: false, error: "Incorrect maintenance password" }, 401);
  }

  const match = timingSafeEqual(sha256(password), sha256(expected));
  if (!match) {
    return noStore({ ok: false, error: "Incorrect maintenance password" }, 401);
  }

  return noStore({ ok: true });
}
