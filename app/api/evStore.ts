import { useEffect, useSyncExternalStore } from "react";
import { INDIA_DISTRICTS } from "./indiaDistricts";

type PersistenceBackend = "mongodb" | "local";

interface LoadDocResult<T> {
  configured: boolean;
  backend: PersistenceBackend;
  value: T | null;
  error?: string;
}

const DB_READ_TIMEOUT_MS = 8000;
const DB_WRITE_TIMEOUT_MS = 25000;

/**
 * null = unknown (probe next time), true = MongoDB working, false = stay local
 * for this page session (no repeated slow timeouts when the DB is down).
 */
let remoteEnabled: boolean | null = null;

/** Read the "ev" document via /api/db; falls back to local mode if not configured/failing. */
async function loadDoc<T>(key: string): Promise<LoadDocResult<T>> {
  if (typeof window === "undefined" || remoteEnabled === false) {
    return { configured: false, backend: "local", value: null };
  }

  try {
    const res = await fetch(`/api/db?key=${encodeURIComponent(key)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(DB_READ_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as LoadDocResult<T>;
    if (!data.configured) {
      remoteEnabled = false;
      return { configured: false, backend: "local", value: null };
    }
    if (data.backend !== "mongodb") {
      remoteEnabled = false;
      return { configured: true, backend: "local", value: null, error: data.error };
    }
    remoteEnabled = true;
    return data;
  } catch (err) {
    remoteEnabled = false;
    return {
      configured: false,
      backend: "local",
      value: null,
      error: err instanceof Error ? err.message : "unreachable",
    };
  }
}

interface EvChanges {
  stations?: { upsert: Station[]; remove: string[] };
  tickets?: { upsert: Ticket[]; remove: string[] };
  reports?: { upsert: DriverReport[]; remove: string[] };
}

/** PUT payload to /api/db (full document or incremental changes). */
async function putDb(payload: {
  key: string;
  value?: unknown;
  changes?: EvChanges;
}): Promise<{ ok: boolean; backend: PersistenceBackend }> {
  if (typeof window === "undefined" || remoteEnabled === false) {
    return { ok: false, backend: "local" };
  }

  try {
    const res = await fetch("/api/db", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(DB_WRITE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as { ok?: boolean; backend?: PersistenceBackend };
    if (data.ok && data.backend === "mongodb") {
      remoteEnabled = true;
      return { ok: true, backend: "mongodb" };
    }
    remoteEnabled = false;
    return { ok: false, backend: "local" };
  } catch {
    remoteEnabled = false;
    return { ok: false, backend: "local" };
  }
}

/** Save the full "ev" document via /api/db; localStorage remains the fallback mirror. */
async function saveDoc(
  key: string,
  value: unknown
): Promise<{ ok: boolean; backend: PersistenceBackend }> {
  return putDb({ key, value });
}

export type Connector = "CCS2" | "Type 2" | "CHAdeMO" | "Tesla Supercharger";
export type StationStatus = "Available" | "Charging" | "Faulty" | "Offline";
export type TicketStatus = "Open" | "In Progress" | "Resolved";
export type TicketSource = "Auto (Fault Status)" | "Driver Report";
export type TicketRaiserType = "customer" | "staff" | "demo";

export interface Station {
  id: string;
  name: string;
  district: string;
  state: string;
  address: string;
  lat: number;
  lng: number;
  connector: Connector;
  powerKw: number;
  pricePerKwh: number;
  status: StationStatus;
  lastUpdated: string;
  reportsCount: { working: number; faulty: number };
}

export interface Ticket {
  id: string;
  stationId: string;
  stationName: string;
  issue: string;
  source: TicketSource;
  status: TicketStatus;
  time: string;

  /** Who raised this ticket (customer at the charger, maintenance staff, or demo seed). */
  raiserType: TicketRaiserType;
  raiserName: string;
  raiserEmail: string;
  raisedAt: string;

  /** Closure audit — set only by closeTicket() with a maintenance user + live GPS. */
  closedByName?: string;
  closedByEmail?: string;
  closedAt?: string;
  closeLat?: number;
  closeLng?: number;
  closeAccuracy?: number;
  thankYouSent?: boolean;
}

export interface DriverReport {
  id: string;
  stationId: string;
  stationName: string;
  worked: boolean;
  time: string;

  /** Reporter identity + location captured at submission time. */
  reporterName: string;
  reporterEmail: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  distanceMeters: number | null;
  /** True when the report was accepted toward the station's count (within 50 m for broken). */
  counted: boolean;
  /** India calendar day (YYYY-MM-DD) of the report — enforces one report/user/station/day. */
  dayKey: string;
}

export interface EvState {
  stations: Station[];
  tickets: Ticket[];
  reports: DriverReport[];
}

/** How many "broken" driver reports flag a station as Faulty automatically. */
export const BROKEN_REPORT_THRESHOLD = 10;

/** A broken report only counts when the reporter is within this distance of the charger. */
export const REPORT_RADIUS_M = 50;

const STORAGE_KEY = "ziacharger-demo-v1";
const EV_DOC_KEY = "ev";

/** Keep enough report history to enforce the once-per-day rule across reloads. */
const MAX_STORED_REPORTS = 500;

/** Calendar day in India (IST): YYYY-MM-DD. */
function currentIndiaDayKey(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export interface ReporterIdentity {
  name: string;
  email: string;
}

export interface ReportPosition {
  lat: number;
  lng: number;
  accuracy?: number | null;
}

export interface ReportResult {
  recorded: boolean;
  counted: boolean;
  distanceMeters: number | null;
  ticketCreated: boolean;
  reason?: "login_required" | "location_required" | "not_near" | "daily_limit";
}

export interface CloserInfo {
  name: string;
  email: string;
}

export interface CloseLocation {
  lat: number;
  lng: number;
  accuracy?: number | null;
}

export interface CloseTicketResult {
  ok: boolean;
  error?: string;
  ticket?: Ticket;
  /** True when closing the ticket set the station back to Available. */
  stationMarkedAvailable?: boolean;
}

/** Haversine distance in metres between two coordinates. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/** Hover/title text: tells whether staff or a customer raised the ticket, and who. */
export function ticketRaiserLabel(ticket: Ticket): string {
  if (ticket.raiserType === "customer") {
    return `Raised by: Customer — ${ticket.raiserName || ticket.raiserEmail || "Unknown"}`;
  }
  if (ticket.raiserType === "staff") {
    return `Raised by: Staff — ${ticket.raiserName || ticket.raiserEmail || "Unknown"}`;
  }
  return "Raised by: Demo data";
}

const STATION_CONNECTORS: Connector[] = [
  "CCS2",
  "Type 2",
  "CHAdeMO",
  "Tesla Supercharger",
];
const STATION_POWER_OPTIONS = [22, 50, 60, 120, 150, 200, 250, 300];
const STATION_PRICE_OPTIONS = [12, 14, 15, 16, 18, 20, 22, 24]; // ₹ per kWh

/** Move a coordinate by `meters` along a compass bearing (0 = north). */
function offsetMeters(
  lat: number,
  lng: number,
  meters: number,
  bearingDeg: number
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (meters * Math.cos(rad)) / 111320;
  const dLng =
    (meters * Math.sin(rad)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return [Number((lat + dLat).toFixed(6)), Number((lng + dLng).toFixed(6))];
}

/**
 * Build the India demo dataset: 2 chargers for every district (763 districts =
 * 1526 stations). Coordinates sit ~35–75 m from a mapped hotel anchor (the
 * hotel itself is never stored or shown).
 */
function buildIndiaStations(): Station[] {
  const stations: Station[] = [];

  INDIA_DISTRICTS.forEach((row, idx) => {
    const district = row.district.replace(/\s+/g, " ").trim();
    const state = row.state;
    for (let k = 0; k < 2; k += 1) {
      const i = idx * 2 + k;
      const [lat, lng] = offsetMeters(
        row.lat,
        row.lng,
        k === 0 ? 36 : 74,
        (idx * 137 + k * 113 + 15) % 360
      );

      let status: StationStatus = "Available";
      if (i % 113 === 5) status = "Faulty";
      else if (i % 157 === 9) status = "Offline";
      else if (i % 13 === 4) status = "Charging";

      const working = (i * 7 + 3) % 31;
      const faulty = status === "Faulty" ? 6 + (i % 4) : (i * 3) % 4;

      stations.push({
        id: `STN-IN-${String(i + 1).padStart(4, "0")}`,
        name: `${district} ${k === 0 ? "City EV Hub" : "Express EV Hub"}`,
        district,
        state,
        address: `${k === 0 ? "Main Road" : "Station Road"}, ${district}, ${state}`,
        lat,
        lng,
        connector: STATION_CONNECTORS[(idx + k) % STATION_CONNECTORS.length],
        powerKw: STATION_POWER_OPTIONS[(idx * 3 + k * 4) % STATION_POWER_OPTIONS.length],
        pricePerKwh: STATION_PRICE_OPTIONS[(idx * 5 + k * 2) % STATION_PRICE_OPTIONS.length],
        status,
        lastUpdated: i % 9 === 0 ? "Just now" : `${(i % 25) + 1} mins ago`,
        reportsCount: { working, faulty },
      });
    }
  });

  return stations;
}

export const INITIAL_STATIONS: Station[] = buildIndiaStations();

function buildInitialTickets(stations: Station[]): Ticket[] {
  return stations
    .filter((s) => s.status === "Faulty" || s.status === "Offline")
    .slice(0, 4)
    .map((s, i) => ({
      id: `TICK-${801 + i}`,
      stationId: s.id,
      stationName: s.name,
      issue:
        s.status === "Faulty"
          ? "Status set to Faulty by operator (Communication error)"
          : "Status set to Offline by operator",
      source: "Auto (Fault Status)",
      status: i % 2 === 0 ? "Open" : "In Progress",
      time: "12 mins ago",
      raiserType: "demo",
      raiserName: "",
      raiserEmail: "",
      raisedAt: "",
    }));
}

function buildInitialReports(stations: Station[]): DriverReport[] {
  return stations.slice(0, 3).map((s, i) => ({
    id: `REP-${801 + i}`,
    stationId: s.id,
    stationName: s.name,
    worked: i !== 1,
    time: `${(i + 1) * 10} mins ago`,
    reporterName: "",
    reporterEmail: "",
    lat: null,
    lng: null,
    accuracy: null,
    distanceMeters: null,
    counted: true,
    dayKey: "",
  }));
}

const INITIAL_TICKETS: Ticket[] = buildInitialTickets(INITIAL_STATIONS);
const INITIAL_REPORTS: DriverReport[] = buildInitialReports(INITIAL_STATIONS);

/** True when the stored station list is the current India dataset (1526 stations). */
function isIndiaDataset(stations: unknown): stations is Station[] {
  if (!Array.isArray(stations) || stations.length !== INDIA_DISTRICTS.length * 2) {
    return false;
  }
  const first = stations[0] as Partial<Station> | undefined;
  const last = stations[stations.length - 1] as Partial<Station> | undefined;
  return Boolean(
    first &&
      last &&
      typeof first.state === "string" &&
      typeof last.state === "string" &&
      typeof first.id === "string" &&
      first.id.startsWith("STN-IN-") &&
      typeof last.id === "string" &&
      last.id.startsWith("STN-IN-")
  );
}

function normalizeTicket(raw: Partial<Ticket>): Ticket {
  const raiserType: TicketRaiserType =
    raw.raiserType === "customer" || raw.raiserType === "staff" || raw.raiserType === "demo"
      ? raw.raiserType
      : "demo";
  return {
    id: typeof raw.id === "string" ? raw.id : "",
    stationId: typeof raw.stationId === "string" ? raw.stationId : "",
    stationName: typeof raw.stationName === "string" ? raw.stationName : "",
    issue: typeof raw.issue === "string" ? raw.issue : "",
    source: raw.source === "Driver Report" ? "Driver Report" : "Auto (Fault Status)",
    status:
      raw.status === "In Progress" || raw.status === "Resolved" ? raw.status : "Open",
    time: typeof raw.time === "string" ? raw.time : "Just now",
    raiserType,
    raiserName: typeof raw.raiserName === "string" ? raw.raiserName : "",
    raiserEmail: typeof raw.raiserEmail === "string" ? raw.raiserEmail : "",
    raisedAt: typeof raw.raisedAt === "string" ? raw.raisedAt : "",
    closedByName: typeof raw.closedByName === "string" ? raw.closedByName : undefined,
    closedByEmail: typeof raw.closedByEmail === "string" ? raw.closedByEmail : undefined,
    closedAt: typeof raw.closedAt === "string" ? raw.closedAt : undefined,
    closeLat: typeof raw.closeLat === "number" ? raw.closeLat : undefined,
    closeLng: typeof raw.closeLng === "number" ? raw.closeLng : undefined,
    closeAccuracy: typeof raw.closeAccuracy === "number" ? raw.closeAccuracy : undefined,
    thankYouSent: Boolean(raw.thankYouSent),
  };
}

function normalizeReport(raw: Partial<DriverReport>): DriverReport {
  return {
    id: typeof raw.id === "string" ? raw.id : "",
    stationId: typeof raw.stationId === "string" ? raw.stationId : "",
    stationName: typeof raw.stationName === "string" ? raw.stationName : "",
    worked: Boolean(raw.worked),
    time: typeof raw.time === "string" ? raw.time : "Just now",
    reporterName: typeof raw.reporterName === "string" ? raw.reporterName : "",
    reporterEmail: typeof raw.reporterEmail === "string" ? raw.reporterEmail : "",
    lat: typeof raw.lat === "number" ? raw.lat : null,
    lng: typeof raw.lng === "number" ? raw.lng : null,
    accuracy: typeof raw.accuracy === "number" ? raw.accuracy : null,
    distanceMeters: typeof raw.distanceMeters === "number" ? raw.distanceMeters : null,
    counted: Boolean(raw.counted),
    dayKey: typeof raw.dayKey === "string" ? raw.dayKey : "",
  };
}

function normalizeState(partial: {
  stations: Station[];
  tickets: Array<Partial<Ticket>>;
  reports?: Array<Partial<DriverReport>>;
}): EvState {
  return {
    stations: partial.stations,
    tickets: partial.tickets.map((t) => normalizeTicket(t)),
    reports: (partial.reports ?? []).map((r) => normalizeReport(r)),
  };
}

function cloneInitialState(): EvState {
  return {
    stations: INITIAL_STATIONS.map((s) => ({ ...s, reportsCount: { ...s.reportsCount } })),
    tickets: INITIAL_TICKETS.map((t) => ({ ...t })),
    reports: INITIAL_REPORTS.map((r) => ({ ...r })),
  };
}

let state: EvState = cloneInitialState();
const SERVER_SNAPSHOT: EvState = state;
const listeners = new Set<() => void>();
let hydrated = false;
/** Incremented on every local state mutation; late remote GETs must not clobber it. */
let stateVersion = 0;

function emit() {
  listeners.forEach((listener) => listener());
}

function saveLocal() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be blocked (private mode / quota) — keep in-memory state.
  }
}

/** Snapshot + diff helpers: send only changed entities to MongoDB. */
let lastSynced: EvState | null = null;
let saveInFlight = false;
let saveQueued = false;

function snapshotState(): EvState {
  return {
    stations: state.stations.map((s) => ({
      ...s,
      reportsCount: { ...s.reportsCount },
    })),
    tickets: state.tickets.map((t) => ({ ...t })),
    reports: state.reports.map((r) => ({ ...r })),
  };
}

function diffById<T extends { id: string }>(
  prev: T[],
  next: T[]
): { upsert: T[]; remove: string[] } {
  const prevById = new Map<string, string>();
  for (const item of prev) prevById.set(item.id, JSON.stringify(item));
  const nextIds = new Set(next.map((x) => x.id));
  return {
    upsert: next.filter((item) => prevById.get(item.id) !== JSON.stringify(item)),
    remove: prev.filter((item) => !nextIds.has(item.id)).map((item) => item.id),
  };
}

function diffState(prev: EvState, next: EvState): EvChanges {
  return {
    stations: diffById(prev.stations, next.stations),
    tickets: diffById(prev.tickets, next.tickets),
    reports: diffById(prev.reports, next.reports),
  };
}

function isEmptyChanges(changes: EvChanges): boolean {
  return [changes.stations, changes.tickets, changes.reports].every(
    (d) => !d || (d.upsert.length === 0 && d.remove.length === 0)
  );
}

function scheduleRemoteSave() {
  if (typeof window === "undefined" || remoteEnabled === false) return;
  if (saveInFlight) {
    saveQueued = true;
    return;
  }
  saveInFlight = true;
  void (async () => {
    try {
      for (;;) {
        const snap = snapshotState();
        const changes = lastSynced ? diffState(lastSynced, snap) : null;
        let res: { ok: boolean; backend: PersistenceBackend };

        if (changes === null) {
          // No baseline yet (first seed/reset): send the full document.
          res = await saveDoc(EV_DOC_KEY, {
            stations: snap.stations,
            tickets: snap.tickets,
            reports: snap.reports,
          });
        } else if (isEmptyChanges(changes)) {
          res = { ok: true, backend: "mongodb" };
        } else {
          res = await putDb({ key: EV_DOC_KEY, changes });
        }

        if (res.ok && res.backend === "mongodb") {
          lastSynced = snap;
        } else if (!res.ok) {
          saveQueued = false;
          break;
        }
        if (!saveQueued) break;
        saveQueued = false;
      }
    } finally {
      saveInFlight = false;
      if (saveQueued) {
        saveQueued = false;
        scheduleRemoteSave();
      }
    }
  })();
}

function persist() {
  // Always keep a localStorage mirror so the app keeps working if MongoDB is
  // not configured or goes down mid-session.
  saveLocal();
  scheduleRemoteSave();
}

function readStorage(): EvState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EvState>;
    if (
      !parsed ||
      !Array.isArray(parsed.stations) ||
      !Array.isArray(parsed.tickets) ||
      !isIndiaDataset(parsed.stations)
    ) {
      return null;
    }
    return normalizeState({
      stations: parsed.stations as Station[],
      tickets: parsed.tickets as Array<Partial<Ticket>>,
      reports: Array.isArray(parsed.reports)
        ? (parsed.reports as Array<Partial<DriverReport>>)
        : [],
    });
  } catch {
    return null;
  }
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;

  // 1) Instant local cache load (also the fallback when MongoDB is unavailable).
  const stored = readStorage();
  if (stored) {
    state = stored;
    emit();
  }

  // 2) If MONGODB_URL is configured and reachable, prefer MongoDB.
  void (async () => {
    const versionAtFetch = stateVersion;
    const remote = await loadDoc<Partial<EvState>>(EV_DOC_KEY);
    // A slow remote GET must never overwrite changes the user made meanwhile.
    if (stateVersion !== versionAtFetch) return;
    if (!remote.configured || remote.backend !== "mongodb") return;

    if (
      remote.value &&
      Array.isArray(remote.value.stations) &&
      Array.isArray(remote.value.tickets) &&
      isIndiaDataset(remote.value.stations)
    ) {
      state = normalizeState({
        stations: remote.value.stations as Station[],
        tickets: remote.value.tickets as Array<Partial<Ticket>>,
        reports: Array.isArray(remote.value.reports)
          ? (remote.value.reports as Array<Partial<DriverReport>>)
          : [],
      });
      lastSynced = snapshotState();
      saveLocal();
      emit();
    } else {
      // Empty database, or data from the old (non-India) dataset: seed/reset
      // with the current India demo state.
      if (remote.value) {
        state = cloneInitialState();
        saveLocal();
        emit();
      }
      const saved = await saveDoc(EV_DOC_KEY, {
        stations: state.stations,
        tickets: state.tickets,
        reports: state.reports,
      });
      if (saved.ok && saved.backend === "mongodb") lastSynced = snapshotState();
    }
  })();
}

function reloadFromStorage() {
  const stored = readStorage();
  if (stored) {
    stateVersion += 1;
    state = stored;
    emit();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return state;
}

function getServerSnapshot() {
  return SERVER_SNAPSHOT;
}

function updateState(updater: (prev: EvState) => EvState) {
  stateVersion += 1;
  state = updater(state);
  persist();
  emit();
}

/** Read the shared demo store (stations, tickets, reports). SSR-safe. */
export function useEvStore(): EvState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    hydrate();
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) reloadFromStorage();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return snapshot;
}

function nextTicketId(tickets: Ticket[]): string {
  let n = Math.floor(100 + Math.random() * 900);
  while (tickets.some((t) => t.id === `TICK-${n}`)) {
    n = Math.floor(100 + Math.random() * 900);
  }
  return `TICK-${n}`;
}

/**
 * Driver feedback — requires a logged-in user (the page gates the whole app).
 * - "Worked" increments the working count; no GPS needed.
 * - "Broken" requires a GPS fix within REPORT_RADIUS_M (50 m) of the station.
 *   Only then does the broken count increase; the report that reaches
 *   BROKEN_REPORT_THRESHOLD (10) flips the station to Faulty and opens a
 *   repair ticket raised by that last reporter.
 */
export function reportStation(
  stationId: string,
  worked: boolean,
  reporter: ReporterIdentity,
  position: ReportPosition | null
): ReportResult {
  let result: ReportResult = {
    recorded: false,
    counted: false,
    distanceMeters: null,
    ticketCreated: false,
  };

  updateState((prev) => {
    const station = prev.stations.find((s) => s.id === stationId);
    if (!station) return prev;

    const cleanName = (reporter?.name ?? "").trim();
    const cleanEmail = (reporter?.email ?? "").trim().toLowerCase();
    if (!cleanEmail) {
      result = { ...result, reason: "login_required" };
      return prev;
    }

    const dayKey = currentIndiaDayKey();
    const alreadyReportedToday = prev.reports.some(
      (r) =>
        r.stationId === stationId &&
        r.reporterEmail.toLowerCase() === cleanEmail &&
        r.dayKey === dayKey
    );
    if (alreadyReportedToday) {
      result = { ...result, reason: "daily_limit" };
      return prev;
    }

    let distance: number | null = null;
    const hasPosition =
      position !== null &&
      Number.isFinite(position.lat) &&
      Number.isFinite(position.lng);

    if (hasPosition) {
      distance = haversineMeters(position.lat, position.lng, station.lat, station.lng);
    }

    if (!worked) {
      if (!hasPosition || !position) {
        result = { ...result, reason: "location_required" };
        return prev;
      }
      if ((distance ?? Infinity) > REPORT_RADIUS_M) {
        result = {
          recorded: false,
          counted: false,
          distanceMeters: distance,
          ticketCreated: false,
          reason: "not_near",
        };
        return prev;
      }
    }

    const workingCount = station.reportsCount.working + (worked ? 1 : 0);
    const faultyCount = station.reportsCount.faulty + (!worked ? 1 : 0);

    let nextStatus: StationStatus = station.status;
    let tickets = prev.tickets;
    let ticketCreated = false;

    const crossedThreshold =
      !worked &&
      faultyCount === BROKEN_REPORT_THRESHOLD &&
      (station.status === "Available" || station.status === "Charging");

    if (crossedThreshold) {
      nextStatus = "Faulty";
      const hasOpenTicket = prev.tickets.some(
        (t) => t.stationId === stationId && t.status !== "Resolved"
      );
      if (!hasOpenTicket) {
        tickets = [
          {
            id: nextTicketId(prev.tickets),
            stationId,
            stationName: station.name,
            issue: `${BROKEN_REPORT_THRESHOLD} driver reports: charger reported broken.`,
            source: "Driver Report",
            status: "Open",
            time: "Just now",
            // The last reporter (the one whose report reached the threshold) raises the ticket.
            raiserType: "customer",
            raiserName: cleanName || cleanEmail,
            raiserEmail: cleanEmail,
            raisedAt: new Date().toISOString(),
          },
          ...prev.tickets,
        ];
        ticketCreated = true;
      }
    }

    const report: DriverReport = {
      id: `REP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      stationId,
      stationName: station.name,
      worked,
      time: "Just now",
      reporterName: cleanName,
      reporterEmail: cleanEmail,
      lat: hasPosition && position ? position.lat : null,
      lng: hasPosition && position ? position.lng : null,
      accuracy:
        hasPosition && position && typeof position.accuracy === "number"
          ? position.accuracy
          : null,
      distanceMeters: distance,
      counted: true,
      dayKey,
    };

    result = {
      recorded: true,
      counted: true,
      distanceMeters: distance,
      ticketCreated,
    };

    return {
      ...prev,
      stations: prev.stations.map((s) =>
        s.id === stationId
          ? {
              ...s,
              status: nextStatus,
              reportsCount: { working: workingCount, faulty: faultyCount },
              lastUpdated: "Just now",
            }
          : s
      ),
      tickets,
      reports: [report, ...prev.reports].slice(0, MAX_STORED_REPORTS),
    };
  });

  return result;
}

/**
 * Maintenance team only: change a station's state.
 * Faulty / Offline changes automatically create a repair ticket if none is open;
 * that ticket is attributed to the staff member (raiserType "staff").
 */
export function setStationStatus(
  stationId: string,
  newStatus: StationStatus,
  staff?: CloserInfo
) {
  updateState((prev) => {
    const station = prev.stations.find((s) => s.id === stationId);
    if (!station || station.status === newStatus) return prev;

    const oldStatus = station.status;
    let tickets = prev.tickets;

    if ((newStatus === "Faulty" || newStatus === "Offline") && oldStatus !== newStatus) {
      const hasOpenTicket = prev.tickets.some(
        (t) =>
          t.stationId === stationId &&
          t.status !== "Resolved" &&
          t.source === "Auto (Fault Status)"
      );
      if (!hasOpenTicket) {
        const staffName = (staff?.name ?? "").trim();
        const staffEmail = (staff?.email ?? "").trim().toLowerCase();
        tickets = [
          {
            id: nextTicketId(prev.tickets),
            stationId,
            stationName: station.name,
            issue: `Station marked as ${newStatus} by maintenance team.`,
            source: "Auto (Fault Status)",
            status: "Open",
            time: "Just now",
            raiserType: "staff",
            raiserName: staffName || "Maintenance staff",
            raiserEmail: staffEmail,
            raisedAt: new Date().toISOString(),
          },
          ...prev.tickets,
        ];
      }
    }

    return {
      ...prev,
      stations: prev.stations.map((s) =>
        s.id === stationId ? { ...s, status: newStatus, lastUpdated: "Just now" } : s
      ),
      tickets,
    };
  });
}

/** Maintenance team only: move an open ticket to In Progress / back to Open (clears any closure audit on reopen). */
export function setTicketStatus(ticketId: string, status: "Open" | "In Progress") {
  updateState((prev) => ({
    ...prev,
    tickets: prev.tickets.map((t) =>
      t.id === ticketId
        ? {
            ...t,
            status,
            closedByName: undefined,
            closedByEmail: undefined,
            closedAt: undefined,
            closeLat: undefined,
            closeLng: undefined,
            closeAccuracy: undefined,
            thankYouSent: false,
          }
        : t
    ),
  }));
}

/**
 * Maintenance team only: close a ticket (status → Resolved). Requires the
 * logged-in maintenance user's name/email + a live GPS fix. Saves the closure
 * audit (who, when, where) for the dashboard closure log.
 */
export function closeTicket(
  ticketId: string,
  closer: CloserInfo,
  location: CloseLocation | null
): CloseTicketResult {
  let result: CloseTicketResult = { ok: false, error: "Ticket not found." };

  updateState((prev) => {
    const ticket = prev.tickets.find((t) => t.id === ticketId);
    if (!ticket) {
      result = { ok: false, error: "Ticket not found." };
      return prev;
    }

    const name = (closer?.name ?? "").trim();
    const email = (closer?.email ?? "").trim().toLowerCase();
    if (!name || !email) {
      result = { ok: false, error: "Maintenance login is required to close a ticket." };
      return prev;
    }

    if (
      !location ||
      !Number.isFinite(location.lat) ||
      !Number.isFinite(location.lng)
    ) {
      result = {
        ok: false,
        error: "Location is required to close a ticket. Allow location access and try again.",
      };
      return prev;
    }

    if (ticket.status === "Resolved") {
      result = { ok: false, error: "Ticket is already closed." };
      return prev;
    }

    const updated: Ticket = {
      ...ticket,
      status: "Resolved",
      closedByName: name,
      closedByEmail: email,
      closedAt: new Date().toISOString(),
      closeLat: location.lat,
      closeLng: location.lng,
      closeAccuracy:
        typeof location.accuracy === "number" ? location.accuracy : undefined,
      thankYouSent: false,
    };

    const otherOpenTickets = prev.tickets.some(
      (t) => t.id !== ticketId && t.stationId === ticket.stationId && t.status !== "Resolved"
    );
    // A closed ticket restores the machine: back to Available unless another
    // ticket for the same station is still open.
    const stationMarkedAvailable = !otherOpenTickets;

    result = { ok: true, ticket: updated, stationMarkedAvailable };
    return {
      ...prev,
      stations: stationMarkedAvailable
        ? prev.stations.map((s) =>
            s.id === ticket.stationId
              ? { ...s, status: "Available" as StationStatus, lastUpdated: "Just now" }
              : s
          )
        : prev.stations,
      tickets: prev.tickets.map((t) => (t.id === ticketId ? updated : t)),
    };
  });

  return result;
}

/** Record that the thank-you email for a closed ticket was sent. */
export function markThankYouSent(ticketId: string) {
  updateState((prev) => ({
    ...prev,
    tickets: prev.tickets.map((t) =>
      t.id === ticketId ? { ...t, thankYouSent: true } : t
    ),
  }));
}

/** Restore the demo data to its initial state. */
export function resetDemoData() {
  hydrated = true;
  stateVersion += 1;
  state = cloneInitialState();
  lastSynced = null; // force a full document save
  persist();
  emit();
}
