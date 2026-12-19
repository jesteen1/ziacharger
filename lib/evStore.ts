import { useEffect, useSyncExternalStore } from "react";

export type Connector = "CCS2" | "Type 2" | "CHAdeMO" | "Tesla Supercharger";
export type StationStatus = "Available" | "Charging" | "Faulty" | "Offline";
export type TicketStatus = "Open" | "In Progress" | "Resolved";
export type TicketSource = "Auto (Fault Status)" | "Driver Report";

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
}

export interface DriverReport {
  id: string;
  stationId: string;
  stationName: string;
  worked: boolean;
  time: string;
}

export interface EvState {
  stations: Station[];
  tickets: Ticket[];
  reports: DriverReport[];
}

/** How many "broken" driver reports flag a station as Faulty automatically. */
export const BROKEN_REPORT_THRESHOLD = 10;

const STORAGE_KEY = "ziacharger-demo-v1";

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
  },
];

const INITIAL_REPORTS: DriverReport[] = [
  {
    id: "REP-801",
    stationId: "STN-104",
    stationName: "Industrial Park Gate 3",
    worked: false,
    time: "12 mins ago",
  },
  {
    id: "REP-802",
    stationId: "STN-102",
    stationName: "Northside Express Charger",
    worked: true,
    time: "25 mins ago",
  },
  {
    id: "REP-803",
    stationId: "STN-106",
    stationName: "Tech Park Station B",
    worked: false,
    time: "1 hour ago",
  },
];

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

function save() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be blocked (private mode / quota) — keep in-memory state.
  }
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
    return {
      stations: parsed.stations as Station[],
      tickets: parsed.tickets as Ticket[],
      reports: Array.isArray(parsed.reports) ? (parsed.reports as DriverReport[]) : [],
    };
  } catch {
    return null;
  }
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  const stored = readStorage();
  if (stored) {
    state = stored;
    emit();
  }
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
  save();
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
 * Driver feedback — available to all users.
 * Working +1 or broken +1. The station only becomes Faulty when the broken
 * count reaches BROKEN_REPORT_THRESHOLD (10), and a repair ticket is created
 * once at that crossing point. Status changes themselves are reserved for
 * the maintenance team (see setStationStatus).
 */
export function reportStation(stationId: string, worked: boolean) {
  updateState((prev) => {
    const station = prev.stations.find((s) => s.id === stationId);
    if (!station) return prev;

    const workingCount = station.reportsCount.working + (worked ? 1 : 0);
    const faultyCount = station.reportsCount.faulty + (!worked ? 1 : 0);

    let nextStatus: StationStatus = station.status;
    let tickets = prev.tickets;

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
          },
          ...prev.tickets,
        ];
      }
    }

    const report: DriverReport = {
      id: `REP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      stationId,
      stationName: station.name,
      worked,
      time: "Just now",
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
}

/**
 * Maintenance team only: change a station's state.
 * Faulty / Offline changes automatically create a repair ticket if none is open.
 */
export function setStationStatus(stationId: string, newStatus: StationStatus) {
  updateState((prev) => {
    const station = prev.stations.find((s) => s.id === stationId);
    if (!station || station.status === newStatus) return prev;

    const oldStatus = station.status;
    let tickets = prev.tickets;

    if ((newStatus === "Faulty" || newStatus === "Offline") && oldStatus !== newStatus) {
      const hasOpenTicket = prev.tickets.some(
        (t) => t.stationId === stationId && t.status !== "Resolved" && t.source === "Auto (Fault Status)"
      );
      if (!hasOpenTicket) {
        tickets = [
          {
            id: nextTicketId(prev.tickets),
            stationId,
            stationName: station.name,
            issue: `Station marked as ${newStatus} by maintenance team.`,
            source: "Auto (Fault Status)",
            status: "Open",
            time: "Just now",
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

/** Maintenance team only: move a repair ticket through its workflow. */
export function setTicketStatus(ticketId: string, status: TicketStatus) {
  updateState((prev) => ({
    ...prev,
    tickets: prev.tickets.map((t) => (t.id === ticketId ? { ...t, status } : t)),
  }));
}

/** Restore the demo data to its initial state. */
export function resetDemoData() {
  hydrated = true;
  state = cloneInitialState();
  save();
  emit();
}
