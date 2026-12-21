import { NextResponse } from "next/server";
import {
  connect,
  isMongoConfigured,
  resetMongoConnection,
  verifyMongoConnection,
} from "@/db";
import { DriverReport, Station, Ticket } from "@/app/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_KEYS = new Set(["ev"]);

function noStore<T>(payload: T, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!ALLOWED_KEYS.has(key)) {
    return noStore({ error: "Unknown store key" }, 400);
  }

  if (!isMongoConfigured()) {
    return noStore({ configured: false, backend: "local", value: null });
  }

  const status = await verifyMongoConnection();
  if (!status.connected) {
    console.warn(
      "MongoDB connection failed — client will fall back to localStorage:",
      status.error ?? "unknown error"
    );
    return noStore({
      configured: true,
      backend: "local",
      value: null,
      error: "MongoDB unavailable; using localStorage",
    });
  }

  try {
    await connect();

    const [stations, tickets, reports] = await Promise.all([
      Station.find({}).sort({ stationId: 1 }).lean(),
      Ticket.find({}).sort({ createdAt: -1, _id: 1 }).lean(),
      DriverReport.find({}).sort({ createdAt: -1, _id: 1 }).limit(50).lean(),
    ]);

    // Empty DB → return null so evStore seeds it with the current demo state.
    if (stations.length === 0) {
      return noStore({ configured: true, backend: "mongodb", value: null });
    }

    return noStore({
      configured: true,
      backend: "mongodb",
      value: {
        stations: stations.map((s) => ({
          id: s.stationId,
          name: s.name,
          district: s.district,
          address: s.address,
          lat: s.lat,
          lng: s.lng,
          connector: s.connector,
          powerKw: s.powerKw,
          pricePerKwh: s.pricePerKwh,
          status: s.status,
          lastUpdated: s.lastUpdated,
          reportsCount: {
            working: s.reportsCount?.working ?? 0,
            faulty: s.reportsCount?.faulty ?? 0,
          },
        })),
        tickets: tickets.map((t) => ({
          id: t.ticketId,
          stationId: t.stationId,
          stationName: t.stationName,
          issue: t.issue,
          source: t.source,
          status: t.status,
          time: t.time,
          raiserType: t.raiserType ?? "demo",
          raiserName: t.raiserName ?? "",
          raiserEmail: t.raiserEmail ?? "",
          raisedAt: t.raisedAt ?? "",
          closedByName: t.closedByName ?? "",
          closedByEmail: t.closedByEmail ?? "",
          closedAt: t.closedAt ?? "",
          closeLat: typeof t.closeLat === "number" ? t.closeLat : undefined,
          closeLng: typeof t.closeLng === "number" ? t.closeLng : undefined,
          closeAccuracy: typeof t.closeAccuracy === "number" ? t.closeAccuracy : undefined,
          thankYouSent: Boolean(t.thankYouSent),
        })),
        reports: reports.map((r) => ({
          id: r.reportId,
          stationId: r.stationId,
          stationName: r.stationName,
          worked: r.worked,
          time: r.time,
          reporterName: r.reporterName ?? "",
          reporterEmail: r.reporterEmail ?? "",
          lat: typeof r.lat === "number" ? r.lat : null,
          lng: typeof r.lng === "number" ? r.lng : null,
          accuracy: typeof r.accuracy === "number" ? r.accuracy : null,
          distanceMeters: typeof r.distanceMeters === "number" ? r.distanceMeters : null,
          counted: Boolean(r.counted),
        })),
      },
    });
  } catch (error) {
    await resetMongoConnection();
    console.warn(
      "MongoDB read failed — client will fall back to localStorage:",
      error instanceof Error ? error.message : error
    );
    return noStore({
      configured: true,
      backend: "local",
      value: null,
      error: "MongoDB read failed; using localStorage",
    });
  }
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return noStore({ ok: false, error: "Invalid JSON body" }, 400);
  }
  if (!isPlainObject(body)) {
    return noStore({ ok: false, error: "Invalid body" }, 400);
  }

  const key = body.key;
  const value = body.value;
  if (typeof key !== "string" || !ALLOWED_KEYS.has(key)) {
    return noStore({ ok: false, error: "Unknown store key" }, 400);
  }
  if (!isPlainObject(value)) {
    return noStore({ ok: false, error: "Invalid value" }, 400);
  }

  const stationsRaw = value.stations;
  const ticketsRaw = value.tickets;
  const reportsRaw = value.reports;
  if (!Array.isArray(stationsRaw) || !Array.isArray(ticketsRaw) || !Array.isArray(reportsRaw)) {
    return noStore({ ok: false, error: "value must contain stations, tickets and reports arrays" }, 400);
  }
  if (JSON.stringify(value).length > 2_000_000) {
    return noStore({ ok: false, error: "Document too large" }, 413);
  }

  if (!isMongoConfigured()) {
    return noStore({ ok: false, backend: "local", error: "MONGODB_URL is not configured" });
  }

  const status = await verifyMongoConnection();
  if (!status.connected) {
    console.warn(
      "MongoDB connection failed — client will fall back to localStorage:",
      status.error ?? "unknown error"
    );
    return noStore({
      ok: false,
      backend: "local",
      error: "MongoDB unavailable; using localStorage",
    });
  }

  try {
    await connect();

    const stations = stationsRaw.filter(isPlainObject).map((s) => {
      const stationId = asString(s.id) || asString(s.stationId);
      if (!stationId) throw new Error("Station is missing its id");
      const counts = isPlainObject(s.reportsCount) ? s.reportsCount : {};
      return {
        stationId,
        name: asString(s.name, "Unnamed station"),
        district: asString(s.district),
        address: asString(s.address),
        lat: asNumber(s.lat),
        lng: asNumber(s.lng),
        connector: asString(s.connector, "CCS2"),
        powerKw: asNumber(s.powerKw),
        pricePerKwh: asNumber(s.pricePerKwh),
        status: asString(s.status, "Available"),
        lastUpdated: asString(s.lastUpdated, "Just now"),
        reportsCount: {
          working: asNumber(counts.working),
          faulty: asNumber(counts.faulty),
        },
      };
    });

    const tickets = ticketsRaw.filter(isPlainObject).map((t) => {
      const ticketId = asString(t.id) || asString(t.ticketId);
      if (!ticketId) throw new Error("Ticket is missing its id");
      return {
        ticketId,
        stationId: asString(t.stationId),
        stationName: asString(t.stationName),
        issue: asString(t.issue),
        source: asString(t.source, "Auto (Fault Status)"),
        status: asString(t.status, "Open"),
        time: asString(t.time, "Just now"),
        raiserType: asString(t.raiserType, "demo"),
        raiserName: asString(t.raiserName),
        raiserEmail: asString(t.raiserEmail),
        raisedAt: asString(t.raisedAt),
        closedByName: asString(t.closedByName),
        closedByEmail: asString(t.closedByEmail),
        closedAt: asString(t.closedAt),
        ...(typeof t.closeLat === "number" && Number.isFinite(t.closeLat)
          ? { closeLat: t.closeLat }
          : {}),
        ...(typeof t.closeLng === "number" && Number.isFinite(t.closeLng)
          ? { closeLng: t.closeLng }
          : {}),
        ...(typeof t.closeAccuracy === "number" && Number.isFinite(t.closeAccuracy)
          ? { closeAccuracy: t.closeAccuracy }
          : {}),
        thankYouSent: Boolean(t.thankYouSent),
      };
    });

    const reports = reportsRaw.slice(0, 50).filter(isPlainObject).map((r) => {
      const reportId = asString(r.id) || asString(r.reportId);
      if (!reportId) throw new Error("Driver report is missing its id");
      return {
        reportId,
        stationId: asString(r.stationId),
        stationName: asString(r.stationName),
        worked: Boolean(r.worked),
        time: asString(r.time, "Just now"),
        reporterName: asString(r.reporterName),
        reporterEmail: asString(r.reporterEmail),
        ...(typeof r.lat === "number" && Number.isFinite(r.lat) ? { lat: r.lat } : {}),
        ...(typeof r.lng === "number" && Number.isFinite(r.lng) ? { lng: r.lng } : {}),
        ...(typeof r.accuracy === "number" && Number.isFinite(r.accuracy)
          ? { accuracy: r.accuracy }
          : {}),
        ...(typeof r.distanceMeters === "number" && Number.isFinite(r.distanceMeters)
          ? { distanceMeters: r.distanceMeters }
          : {}),
        counted: Boolean(r.counted),
      };
    });

    if (stations.length > 0) {
      await Station.bulkWrite(
        stations.map((doc) => ({
          updateOne: { filter: { stationId: doc.stationId }, update: { $set: doc }, upsert: true },
        }))
      );
    }
    await Station.deleteMany({ stationId: { $nin: stations.map((s) => s.stationId) } });

    if (tickets.length > 0) {
      await Ticket.bulkWrite(
        tickets.map((doc) => ({
          updateOne: { filter: { ticketId: doc.ticketId }, update: { $set: doc }, upsert: true },
        }))
      );
    }
    await Ticket.deleteMany({ ticketId: { $nin: tickets.map((t) => t.ticketId) } });

    if (reports.length > 0) {
      await DriverReport.bulkWrite(
        reports.map((doc) => ({
          updateOne: { filter: { reportId: doc.reportId }, update: { $set: doc }, upsert: true },
        }))
      );
    }
    await DriverReport.deleteMany({ reportId: { $nin: reports.map((r) => r.reportId) } });

    return noStore({ ok: true, backend: "mongodb" });
  } catch (error) {
    await resetMongoConnection();
    console.warn(
      "MongoDB write failed — client will fall back to localStorage:",
      error instanceof Error ? error.message : error
    );
    return noStore({
      ok: false,
      backend: "local",
      error: "MongoDB write failed; using localStorage",
    });
  }
}
