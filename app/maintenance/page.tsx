"use client";

import React, { useState } from "react";
import Link from "next/link";
import AuthNav from "@/app/components/AuthNav";
import {
  BROKEN_REPORT_THRESHOLD,
  REPORT_RADIUS_M,
  closeTicket,
  markThankYouSent,
  resetDemoData,
  setStationStatus,
  setTicketStatus,
  ticketRaiserLabel,
  useEvStore,
  type StationStatus,
  type TicketStatus,
} from "@/app/api/evStore";
import { useAuth } from "@/app/api/authStore";
import { getCurrentPosition, isGeolocationSupported } from "@/app/api/gpstracker";

const FILTERS: Array<"All" | TicketStatus> = ["All", "Open", "In Progress", "Resolved"];

const STATUS_BUTTON_COLORS: Record<StationStatus, string> = {
  Available: "bg-emerald-600 text-white shadow-md",
  Charging: "bg-cyan-600 text-white shadow-md",
  Faulty: "bg-rose-600 text-white shadow-md",
  Offline: "bg-slate-700 text-white shadow-md",
};

export default function MaintenancePage() {
  const { stations, tickets, reports } = useEvStore();
  const { user, ready } = useAuth();
  const [ticketFilter, setTicketFilter] = useState<"All" | TicketStatus>("All");
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [stationQuery, setStationQuery] = useState("");
  const [stationLimit, setStationLimit] = useState(12);

  const openCount = tickets.filter((t) => t.status === "Open").length;
  const progressCount = tickets.filter((t) => t.status === "In Progress").length;
  const resolvedCount = tickets.filter((t) => t.status === "Resolved").length;
  const brokenStations = stations.filter((s) => s.status === "Faulty" || s.status === "Offline").length;
  const closureLogs = tickets
    .filter((t) => t.status === "Resolved" && typeof t.closedAt === "string" && t.closedAt)
    .slice()
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));

  const filteredMaintStations = stations.filter((s) => {
    const q = stationQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q) ||
      s.district.toLowerCase().includes(q) ||
      s.state.toLowerCase().includes(q)
    );
  });
  const visibleMaintStations = filteredMaintStations.slice(0, stationLimit);

  const visibleTickets =
    ticketFilter === "All" ? tickets : tickets.filter((t) => t.status === ticketFilter);
  const brokenReports = reports.filter((r) => !r.worked).slice(0, 12);

  function handleTicketStatus(ticketId: string, status: "Open" | "In Progress") {
    if (!user || user.role !== "maintenance") return;
    setTicketStatus(ticketId, status);
    setBannerMessage(`Ticket ${ticketId} updated to ${status}.`);
  }

  function handleStationStatus(stationId: string, newStatus: StationStatus) {
    if (!user || user.role !== "maintenance") return;
    const target = stations.find((s) => s.id === stationId);
    if (!target) return;
    setStationStatus(stationId, newStatus, { name: user.name, email: user.email });
    setBannerMessage(
      `'${target.name}' status updated from ${target.status} to ${newStatus}.`
    );
  }

  /** Close a ticket: needs a live GPS fix; saves closer name/email/time/location and
   *  triggers the automatic thank-you email to the customer who raised it. */
  async function handleCloseTicket(ticketId: string) {
    if (!user || user.role !== "maintenance") return;
    setGpsError(null);
    setClosingId(ticketId);

    try {
      if (!isGeolocationSupported()) {
        throw new Error("Geolocation is not supported in this browser.");
      }
      const pos = await getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      });

      const closed = closeTicket(
        ticketId,
        { name: user.name, email: user.email },
        { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy }
      );
      if (!closed.ok || !closed.ticket) {
        setGpsError(closed.error ?? "Unable to close the ticket.");
        return;
      }

      const ticket = closed.ticket;
      if (ticket.raiserType === "customer" && ticket.raiserEmail) {
        let emailSent = false;
        try {
          const res = await fetch("/api/notify", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              type: "ticket-closed",
              to: ticket.raiserEmail,
              name: ticket.raiserName,
              stationName: ticket.stationName,
              ticketId: ticket.id,
            }),
            cache: "no-store",
          });
          const data = (await res.json().catch(() => ({}))) as { sent?: boolean };
          emailSent = res.ok && data.sent === true;
        } catch {
          emailSent = false;
        }
        if (emailSent) markThankYouSent(ticket.id);
        const stationNote = closed.stationMarkedAvailable
          ? ` Station '${ticket.stationName}' is back to Available.`
          : "";
        setBannerMessage(
          emailSent
            ? `Ticket ${ticket.id} closed.${stationNote} Thank-you email sent to ${ticket.raiserEmail}.`
            : `Ticket ${ticket.id} closed.${stationNote} The in-app thank-you is shown; the thank-you email could not be sent.`
        );
      } else {
        const stationNote = closed.stationMarkedAvailable
          ? ` Station '${ticket.stationName}' is back to Available.`
          : "";
        setBannerMessage(`Ticket ${ticket.id} closed.${stationNote}`);
      }
    } catch (err) {
      setGpsError(
        `Location is required to close a ticket. Allow location access in your browser and try again.${
          err instanceof Error ? ` (${err.message})` : ""
        }`
      );
    } finally {
      setClosingId(null);
    }
  }

  function handleReset() {
    resetDemoData();
    setBannerMessage("Demo data reset to the initial state.");
  }

  function filterCount(filter: "All" | TicketStatus) {
    if (filter === "All") return tickets.length;
    return tickets.filter((t) => t.status === filter).length;
  }

  if (!ready) {
    return (
      <div
        className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-xs text-slate-400"
        aria-busy="true"
      >
        Loading maintenance console…
      </div>
    );
  }

  if (!user || user.role !== "maintenance") {
    const signedIn = Boolean(user);
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-amber-600 flex items-center justify-center font-bold text-white shadow-lg shadow-amber-600/30">
                🛠
              </div>
              <span className="font-semibold text-white tracking-tight">Maintenance Console</span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-7 text-center space-y-4 shadow-2xl">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-600 flex items-center justify-center text-xl shadow-lg shadow-amber-600/30">
              🔒
            </div>
            <h1 className="text-xl font-bold text-white">
              {signedIn ? "Maintenance team access only" : "Maintenance login required"}
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {signedIn
                ? "This console is limited to accounts with the maintenance role. Log in with a maintenance account to continue."
                : "Tickets, station state controls and closure logs are available only to the maintenance team. Log in with a maintenance account."}
            </p>
            <div className="flex flex-col gap-2">
              <Link
                href="/login"
                className="py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm"
              >
                Log in
              </Link>
              <Link
                href="/maintenance/signup"
                className="py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-amber-500/50 text-slate-200 font-medium text-sm"
              >
                Create a maintenance account
              </Link>
              {signedIn && (
                <Link href="/ev-stations" className="text-xs text-slate-400 hover:text-slate-200 underline">
                  ← Back to the customer map
                </Link>
              )}
            </div>
            <p className="text-[10px] text-slate-500">
              Normal user accounts cannot open the ticket list or close tickets.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2" title="Back to home">
            <div className="h-8 w-8 rounded-lg bg-amber-600 flex items-center justify-center font-bold text-white shadow-lg shadow-amber-600/30">
              🛠
            </div>
            <span className="font-semibold text-white tracking-tight">
              Maintenance Console
            </span>
          </Link>

          <div className="flex items-center gap-2 text-xs">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-amber-500/10 border-amber-500/30 text-amber-300 font-mono">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Maintenance team
            </span>
            <Link
              href="/"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-amber-500/50 text-slate-300 font-medium"
            >
              Home
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8 flex-1">
        {bannerMessage && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between">
            <span>🛠 {bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-slate-400 hover:text-white font-bold ml-4"
            >
              ✕
            </button>
          </div>
        )}

        {/* Intro + stats */}
        <section className="space-y-4">
          <div>
            <span className="text-xs font-mono uppercase text-amber-400">
              Staff area · repair tickets
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
              Repair Tickets &amp; Station Status
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Only the maintenance team can change a station&apos;s state or move repair
              tickets. Customers can report broken chargers — {BROKEN_REPORT_THRESHOLD}{" "}
              broken reports automatically flag a station as Faulty and open a ticket. Closing a
              ticket automatically sets its station back to Available.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
              <div className="text-2xl font-bold text-rose-300">{openCount}</div>
              <div className="text-[11px] font-mono uppercase text-slate-400 mt-1">
                Open tickets
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
              <div className="text-2xl font-bold text-amber-300">{progressCount}</div>
              <div className="text-[11px] font-mono uppercase text-slate-400 mt-1">
                In progress
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
              <div className="text-2xl font-bold text-emerald-300">{resolvedCount}</div>
              <div className="text-[11px] font-mono uppercase text-slate-400 mt-1">
                Resolved
              </div>
            </div>
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4">
              <div className="text-2xl font-bold text-white">{brokenStations}</div>
              <div className="text-[11px] font-mono uppercase text-slate-400 mt-1">
                Faulty / Offline stations
              </div>
            </div>
          </div>
        </section>

        {/* Repair tickets */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-mono uppercase text-amber-400">
                Repair tickets
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                Tickets ({tickets.length})
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setTicketFilter(filter)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    ticketFilter === filter
                      ? "bg-amber-600 border-amber-500 text-white"
                      : "bg-slate-950 border-slate-800 text-slate-300 hover:border-amber-500/40"
                  }`}
                >
                  {filter} ({filterCount(filter)})
                </button>
              ))}
            </div>
          </div>

          {gpsError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed"
            >
              📍 {gpsError}
            </div>
          )}

          {visibleTickets.length === 0 ? (
            <p className="text-xs text-slate-500">No tickets in this view.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visibleTickets.map((t) => (
                <div
                  key={t.id}
                  title={ticketRaiserLabel(t)}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white text-sm">{t.stationName}</span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                        t.status === "Open"
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                          : t.status === "In Progress"
                          ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                          : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 leading-relaxed">{t.issue}</div>
                  <div className="text-[10px] text-slate-500">{ticketRaiserLabel(t)}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 pt-2 border-t border-slate-900">
                    <span>
                      ID: {t.id} • {t.source}
                    </span>
                    <span>{t.time}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {t.status === "Open" && (
                      <button
                        type="button"
                        onClick={() => handleTicketStatus(t.id, "In Progress")}
                        className="px-2.5 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[11px] border border-amber-500/30"
                      >
                        Start repair
                      </button>
                    )}
                    {t.status !== "Resolved" && (
                      <button
                        type="button"
                        onClick={() => handleCloseTicket(t.id)}
                        disabled={closingId === t.id}
                        title="Closes the ticket with your name, email, time and live GPS location"
                        className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-60 text-emerald-300 text-[11px] border border-emerald-500/30"
                      >
                        {closingId === t.id ? "Getting GPS…" : "Close ticket"}
                      </button>
                    )}
                    {t.status === "Resolved" && (
                      <button
                        type="button"
                        onClick={() => handleTicketStatus(t.id, "Open")}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] border border-slate-700"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Closure log */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div>
            <span className="text-xs font-mono uppercase text-emerald-400">
              Closure log
            </span>
            <h2 className="text-lg font-semibold text-white mt-0.5">
              Closed tickets ({closureLogs.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Every closed ticket keeps who closed it, their email, the time and their GPS
              location when closing.
            </p>
          </div>

          {closureLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No tickets closed yet.</p>
          ) : (
            <div className="space-y-2">
              {closureLogs.map((t) => (
                <div
                  key={t.id}
                  title={ticketRaiserLabel(t)}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {t.id} • {t.stationName}
                    </span>
                    <span className="text-[10px] font-mono text-emerald-300">
                      {t.closedAt ? new Date(t.closedAt).toLocaleString() : "—"}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{t.issue}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-900 text-[10px] font-mono text-slate-400">
                    <span>
                      Closed by:{" "}
                      <span className="text-slate-200">
                        {t.closedByName || "—"} ({t.closedByEmail || "—"})
                      </span>
                    </span>
                    <span>
                      Location:{" "}
                      {typeof t.closeLat === "number" && typeof t.closeLng === "number" ? (
                        <a
                          href={`https://maps.google.com/?q=${t.closeLat},${t.closeLng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-300 underline"
                        >
                          {t.closeLat.toFixed(5)}, {t.closeLng.toFixed(5)}
                          {typeof t.closeAccuracy === "number"
                            ? ` ±${Math.round(t.closeAccuracy)} m`
                            : ""}
                        </a>
                      ) : (
                        "—"
                      )}
                    </span>
                    <span>{ticketRaiserLabel(t)}</span>
                    <span>
                      Thank-you email:{" "}
                      {t.thankYouSent
                        ? "sent"
                        : t.raiserType === "customer"
                        ? "not sent"
                        : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Broken report list */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div>
            <span className="text-xs font-mono uppercase text-rose-400">
              Broken report list
            </span>
            <h2 className="text-lg font-semibold text-white mt-0.5">
              Driver reports — broken ({reports.filter((r) => !r.worked).length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Latest broken reports from drivers. A station flips to Faulty automatically when
              its broken count reaches {BROKEN_REPORT_THRESHOLD}.
            </p>
          </div>

          {brokenReports.length === 0 ? (
            <p className="text-xs text-slate-500">No broken reports yet.</p>
          ) : (
            <div className="space-y-2">
              {brokenReports.map((r) => {
                const station = stations.find((s) => s.id === r.stationId);
                const faultyCount = station?.reportsCount.faulty ?? 0;
                return (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <span className="flex flex-wrap items-center gap-2 text-slate-200">
                      <span className="h-2 w-2 rounded-full bg-rose-400" />
                      <span className="font-semibold">{r.stationName}</span>
                      <span className="text-slate-500 font-mono text-[10px]">
                        {r.stationId}
                      </span>
                      <span className="text-slate-400 text-[10px]">
                        {r.reporterName ? `by ${r.reporterName}` : "demo driver"}
                        {typeof r.distanceMeters === "number"
                          ? ` • ${Math.round(r.distanceMeters)} m from charger`
                          : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-3 text-[10px] font-mono text-slate-500">
                      <span className="text-rose-300">
                        broken {faultyCount}/{BROKEN_REPORT_THRESHOLD}
                      </span>
                      <span>{r.time}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Station state management */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div>
            <span className="text-xs font-mono uppercase text-emerald-400">
              Station state control
            </span>
            <h2 className="text-lg font-semibold text-white mt-0.5">
              Manage charger states ({filteredMaintStations.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Only maintenance can change these. Setting a station to Faulty or Offline creates
              a repair ticket automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              id="station-search"
              type="text"
              value={stationQuery}
              onChange={(e) => {
                setStationQuery(e.target.value);
                setStationLimit(12);
              }}
              placeholder="Search station, district, state or ID…"
              className="w-full sm:w-80 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <span className="text-[11px] font-mono text-slate-500">
              Showing {visibleMaintStations.length} of {filteredMaintStations.length}
            </span>
          </div>

          <div className="space-y-3">
            {visibleMaintStations.map((st) => (
              <div
                key={st.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white text-sm">{st.name}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400">
                        {st.id}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        {st.connector}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {st.address} · {st.district} · broken reports: {st.reportsCount.faulty}/
                      {BROKEN_REPORT_THRESHOLD}
                    </div>
                  </div>

                  <span
                    className={`text-xs px-3 py-1 rounded-full font-semibold border flex items-center gap-1.5 ${
                      st.status === "Available"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : st.status === "Charging"
                        ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                        : st.status === "Faulty"
                        ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                        : "bg-slate-800 border-slate-700 text-slate-400"
                    }`}
                  >
                    {st.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-400 text-[11px] mr-1">Set state:</span>
                  {(["Available", "Charging", "Faulty", "Offline"] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleStationStatus(st.id, opt)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                        st.status === opt
                          ? STATUS_BUTTON_COLORS[opt]
                          : "bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {filteredMaintStations.length > stationLimit && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setStationLimit((n) => n + 12)}
                  className="px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-xs text-slate-200 font-medium"
                >
                  Show more stations ({filteredMaintStations.length - stationLimit} remaining)
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Demo controls */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900/60 border border-slate-800 px-5 py-4 text-xs text-slate-400">
          <span>
            Data is stored in MongoDB when configured, otherwise in this browser (localStorage).
            This console requires a logged-in maintenance account. Reports count only within{" "}
            {REPORT_RADIUS_M} m of the charger.
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-rose-500/50 text-slate-300 font-medium"
          >
            Reset demo data
          </button>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        ziacharger Maintenance Console • Zoho Developer Community Hackathon 2026
        <br />
        <Link href="/" className="underline hover:text-slate-300">
          ← Back to home
        </Link>
        <div className="mt-3 flex justify-center">
          <AuthNav />
        </div>
      </footer>
    </div>
  );
}
