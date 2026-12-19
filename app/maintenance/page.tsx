"use client";

import React, { useState } from "react";
import Link from "next/link";
import AuthNav from "@/app/components/AuthNav";
import {
  BROKEN_REPORT_THRESHOLD,
  resetDemoData,
  setStationStatus,
  setTicketStatus,
  useEvStore,
  type StationStatus,
  type TicketStatus,
} from "@/api/evStore";

const FILTERS: Array<"All" | TicketStatus> = ["All", "Open", "In Progress", "Resolved"];

const STATUS_BUTTON_COLORS: Record<StationStatus, string> = {
  Available: "bg-emerald-600 text-white shadow-md",
  Charging: "bg-cyan-600 text-white shadow-md",
  Faulty: "bg-rose-600 text-white shadow-md",
  Offline: "bg-slate-700 text-white shadow-md",
};

export default function MaintenancePage() {
  const { stations, tickets, reports } = useEvStore();
  const [ticketFilter, setTicketFilter] = useState<"All" | TicketStatus>("All");
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const openCount = tickets.filter((t) => t.status === "Open").length;
  const progressCount = tickets.filter((t) => t.status === "In Progress").length;
  const resolvedCount = tickets.filter((t) => t.status === "Resolved").length;
  const brokenStations = stations.filter((s) => s.status === "Faulty" || s.status === "Offline").length;

  const visibleTickets =
    ticketFilter === "All" ? tickets : tickets.filter((t) => t.status === ticketFilter);
  const brokenReports = reports.filter((r) => !r.worked).slice(0, 12);

  function handleTicketStatus(ticketId: string, status: TicketStatus) {
    setTicketStatus(ticketId, status);
    setBannerMessage(`Ticket ${ticketId} updated to ${status}.`);
  }

  function handleStationStatus(stationId: string, newStatus: StationStatus) {
    const target = stations.find((s) => s.id === stationId);
    if (!target) return;
    setStationStatus(stationId, newStatus);
    setBannerMessage(
      `'${target.name}' status updated from ${target.status} to ${newStatus}.`
    );
  }

  function handleReset() {
    resetDemoData();
    setBannerMessage("Demo data reset to the initial state.");
  }

  function filterCount(filter: "All" | TicketStatus) {
    if (filter === "All") return tickets.length;
    return tickets.filter((t) => t.status === filter).length;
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
              href="/ev-stations"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-slate-300 font-medium"
            >
              ← Customer Map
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
              broken reports automatically flag a station as Faulty and open a ticket.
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

          {visibleTickets.length === 0 ? (
            <p className="text-xs text-slate-500">No tickets in this view.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visibleTickets.map((t) => (
                <div
                  key={t.id}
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
                        onClick={() => handleTicketStatus(t.id, "Resolved")}
                        className="px-2.5 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[11px] border border-emerald-500/30"
                      >
                        Mark resolved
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
                    <span className="flex items-center gap-2 text-slate-200">
                      <span className="h-2 w-2 rounded-full bg-rose-400" />
                      <span className="font-semibold">{r.stationName}</span>
                      <span className="text-slate-500 font-mono text-[10px]">
                        {r.stationId}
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
              Manage charger states ({stations.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Only maintenance can change these. Setting a station to Faulty or Offline creates
              a repair ticket automatically.
            </p>
          </div>

          <div className="space-y-3">
            {stations.map((st) => (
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
          </div>
        </section>

        {/* Demo controls */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900/60 border border-slate-800 px-5 py-4 text-xs text-slate-400">
          <span>
            Demo data is stored in this browser (localStorage) and shared with the customer page.
            This console has no real authentication in the demo.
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
        <Link href="/ev-stations" className="underline hover:text-slate-300">
          ← Back to customer map
        </Link>
        <div className="mt-3 flex justify-center">
          <AuthNav />
        </div>
      </footer>
    </div>
  );
}
