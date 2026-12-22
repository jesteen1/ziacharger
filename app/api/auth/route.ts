import { NextResponse } from "next/server";
import { handleAuthAction } from "@/app/api/authServer";
import { isMongoConfigured, verifyMongoConnection } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function noStore<T>(payload: T, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  if (!isMongoConfigured()) {
    console.log("[ziacharger] Auth state: localStorage fallback — MONGODB_URL not configured");
    return noStore({ configured: false, backend: "local" });
  }
  const result = await verifyMongoConnection();
  const backend = result.connected ? "mongodb" : "local";
  console.log(
    `[ziacharger] Auth state: ${backend === "mongodb" ? "MongoDB backend" : "localStorage fallback"} — status check`
  );
  return noStore({ configured: true, backend });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStore({ ok: false, error: "Invalid JSON body" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return noStore({ ok: false, error: "Invalid JSON body" }, 400);
  }
  const data = body as Record<string, unknown>;
  const result = await handleAuthAction(data.action, data);
  return noStore(result.payload, result.status);
}
