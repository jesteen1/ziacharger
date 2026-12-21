import { useEffect, useSyncExternalStore } from "react";

type PersistenceBackend = "mongodb" | "local";

interface LoadDocResult<T> {
  configured: boolean;
  backend: PersistenceBackend;
  value: T | null;
  error?: string;
}

const DB_REQUEST_TIMEOUT_MS = 4000;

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
      signal: AbortSignal.timeout(DB_REQUEST_TIMEOUT_MS),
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

/** Save the "ev" document via /api/db; localStorage remains the fallback mirror. */
async function saveDoc(
  key: string,
  value: unknown
): Promise<{ ok: boolean; backend: PersistenceBackend }> {
  if (typeof window === "undefined" || remoteEnabled === false) {
    return { ok: false, backend: "local" };
  }

  try {
    const res = await fetch("/api/db", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, value }),
      cache: "no-store",
      signal: AbortSignal.timeout(DB_REQUEST_TIMEOUT_MS),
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

export type Connector = "CCS2" | "Type 2" | "CHAdeMO" | "Tesla Supercharger";
export type StationStatus = "Available" | "Charging" | "Faulty" | "Offline";
export type TicketStatus = "Open" | "In Progress" | "Resolved";
export type TicketSource = "Auto (Fault Status)" | "Driver Report";
export type TicketRaiserType = "customer" | "staff" | "demo";

export interface Station {
  id: string;
  name: string;
  district: string;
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
  reason?: "login_required" | "location_required" | "not_near";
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

export const INITIAL_STATIONS: Station[] = [
  {
    id: "STN-101",
    name: "Central Metro Hub",
    district: "Central Business District",
    address: "124 Market St, Downtown",
    lat: 1.290270,
    lng: 103.851959,
    connector: "CCS2",
    powerKw: 150,
    pricePerKwh: 0.28,
    status: "Available",
    lastUpdated: "Just now",
    reportsCount: { working: 14, faulty: 0 },
  },
  {
    id: "STN-102",
    name: "Northside Express Charger",
    district: "North District",
    address: "45 Pine Hill Road",
    lat: 1.352083,
    lng: 103.819836,
    connector: "CCS2",
    powerKw: 300,
    pricePerKwh: 0.35,
    status: "Charging",
    lastUpdated: "2 mins ago",
    reportsCount: { working: 22, faulty: 1 },
  },
  {
    id: "STN-103",
    name: "Southpoint Mall Station",
    district: "South District",
    address: "88 Ocean Drive",
    lat: 1.264360,
    lng: 103.822360,
    connector: "Type 2",
    powerKw: 22,
    pricePerKwh: 0.20,
    status: "Available",
    lastUpdated: "5 mins ago",
    reportsCount: { working: 8, faulty: 0 },
  },
  {
    id: "STN-104",
    name: "Industrial Park Gate 3",
    district: "West Industrial Zone",
    address: "10 Logistics Way",
    lat: 1.332900,
    lng: 103.743600,
    connector: "CHAdeMO",
    powerKw: 50,
    pricePerKwh: 0.30,
    status: "Faulty",
    lastUpdated: "12 mins ago",
    reportsCount: { working: 2, faulty: 5 },
  },
  {
    id: "STN-105",
    name: "Coastal Marina Bay",
    district: "East Coastal Corridor",
    address: "500 Harbor Boulevard",
    lat: 1.300000,
    lng: 103.870000,
    connector: "Tesla Supercharger",
    powerKw: 250,
    pricePerKwh: 0.32,
    status: "Available",
    lastUpdated: "1 min ago",
    reportsCount: { working: 19, faulty: 0 },
  },
  {
    id: "STN-106",
    name: "Tech Park Station B",
    district: "West Industrial Zone",
    address: "14 Innovation Avenue",
    lat: 1.340000,
    lng: 103.750000,
    connector: "Type 2",
    powerKw: 50,
    pricePerKwh: 0.25,
    status: "Offline",
    lastUpdated: "1 hour ago",
    reportsCount: { working: 5, faulty: 3 },
  },
  {
    id: "STN-107",
    name: "North Valley Supercharger",
    district: "North District",
    address: "302 High Valley Road",
    lat: 1.380000,
    lng: 103.830000,
    connector: "CCS2",
    powerKw: 200,
    pricePerKwh: 0.30,
    status: "Available",
    lastUpdated: "Just now",
    reportsCount: { working: 11, faulty: 0 },
  },
];

const INITIAL_TICKETS: Ticket[] = [
  {
    id: "TICK-801",
    stationId: "STN-104",
    stationName: "Industrial Park Gate 3",
    issue: "Status set to Faulty by operator (Communication error)",
    source: "Auto (Fault Status)",
    status: "Open",
    time: "12 mins ago",
    raiserType: "demo",
    raiserName: "",
    raiserEmail: "",
    raisedAt: "",
  },
];

const INITIAL_REPORTS: DriverReport[] = [
  {
    id: "REP-801",
    stationId: "STN-104",
    stationName: "Industrial Park Gate 3",
    worked: false,
    time: "12 mins ago",
    reporterName: "",
    reporterEmail: "",
    lat: null,
    lng: null,
    accuracy: null,
    distanceMeters: null,
    counted: false,
  },
  {
    id: "REP-802",
    stationId: "STN-102",
    stationName: "Northside Express Charger",
    worked: true,
    time: "25 mins ago",
    reporterName: "",
    reporterEmail: "",
    lat: null,
    lng: null,
    accuracy: null,
    distanceMeters: null,
    counted: true,
  },
  {
    id: "REP-803",
    stationId: "STN-106",
    stationName: "Tech Park Station B",
    worked: false,
    time: "1 hour ago",
    reporterName: "",
    reporterEmail: "",
    lat: null,
    lng: null,
    accuracy: null,
    distanceMeters: null,
    counted: false,
  },
];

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

function persist() {
  // Always keep a localStorage mirror so the app keeps working if MongoDB is
  // not configured or goes down mid-session.
  saveLocal();
  if (typeof window === "undefined") return;
  void saveDoc(EV_DOC_KEY, {
    stations: state.stations,
    tickets: state.tickets,
    reports: state.reports,
  });
}

function readStorage(): EvState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EvState>;
    if (!parsed || !Array.isArray(parsed.stations) || !Array.isArray(parsed.tickets)) {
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
    const remote = await loadDoc<Partial<EvState>>(EV_DOC_KEY);
    if (!remote.configured || remote.backend !== "mongodb") return;

    if (remote.value && Array.isArray(remote.value.stations) && Array.isArray(remote.value.tickets)) {
      state = normalizeState({
        stations: remote.value.stations as Station[],
        tickets: remote.value.tickets as Array<Partial<Ticket>>,
        reports: Array.isArray(remote.value.reports)
          ? (remote.value.reports as Array<Partial<DriverReport>>)
          : [],
      });
      saveLocal();
      emit();
    } else {
      // First run against an empty MongoDB: seed it with the current demo state.
      await saveDoc(EV_DOC_KEY, {
        stations: state.stations,
        tickets: state.tickets,
        reports: state.reports,
      });
    }
  })();
}

function reloadFromStorage() {
  const stored = readStorage();
  if (stored) {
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
      reports: [report, ...prev.reports].slice(0, 50),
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
  state = cloneInitialState();
  persist();
  emit();
}
