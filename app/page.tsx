import Link from "next/link";
import AuthNav from "@/app/components/AuthNav";

const FEATURES = [
  {
    icon: "🛰️",
    title: "Live GPS & real map",
    text: "Browser geolocation permission, an accuracy circle and an interactive street map (Leaflet + Esri) that follows your real position.",
  },
  {
    icon: "⚡",
    title: "True station status",
    text: "Available, Charging, Faulty or Offline — set only by the maintenance team, and shown live on map pins, popups and the station list.",
  },
  {
    icon: "🤖",
    title: "Zia Agent assistant",
    text: "Ask in plain language. It understands connectors and districts, ranks stations by distance and explains its pick.",
  },
  {
    icon: "🔁",
    title: "Automatic rerouting",
    text: "When your charger goes down, the agent instantly suggests the next best working station and sends a new route.",
  },
  {
    icon: "👍",
    title: "Driver feedback",
    text: "Drivers mark stations as Worked or Broken. Ten broken reports automatically flag a station as Faulty and open a repair ticket.",
  },
  {
    icon: "🎫",
    title: "Auto fault tickets",
    text: "Faulty or Offline stations create repair tickets for operators in Zoho Desk & Cliq — zero manual reporting.",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Share your position",
    text: "Allow GPS once (or use the simulated downtown position). The map centres on you and the list sorts by real distance.",
  },
  {
    number: "02",
    title: "Pick your connector",
    text: "CCS2, Type 2, CHAdeMO or Tesla Supercharger — plus an optional district filter across the network.",
  },
  {
    number: "03",
    title: "Agent finds the best charger",
    text: "Zia Agent filters stations that are working and free, sorts them by distance and replies with address, power and price.",
  },
  {
    number: "04",
    title: "Station fails mid-route?",
    text: "Report it broken — 10 broken reports (or the maintenance team) mark it Faulty, and the agent reroutes you to the next available charger.",
  },
  {
    number: "05",
    title: "Operator gets a ticket",
    text: "Fault reports and 10 broken reports open a repair ticket in the maintenance console, so the station is fixed before the next driver arrives.",
  },
];

const STATUSES = [
  {
    name: "Available",
    dot: "bg-emerald-400",
    ring: "border-emerald-500/40",
    text: "Verified working and free to charge right now.",
  },
  {
    name: "Charging",
    dot: "bg-cyan-400",
    ring: "border-cyan-500/40",
    text: "In use by another driver — the agent can suggest the nearest free alternative.",
  },
  {
    name: "Faulty",
    dot: "bg-rose-400",
    ring: "border-rose-500/40",
    text: "Reported broken by an operator or drivers. A repair ticket is raised automatically.",
  },
  {
    name: "Offline",
    dot: "bg-slate-500",
    ring: "border-slate-600",
    text: "No heartbeat or signal from the charger. Treated as unavailable and ticketed.",
  },
];

const STATS = [
  { value: "7", label: "Demo stations" },
  { value: "4", label: "Connector types" },
  { value: "4", label: "Live states" },
  { value: "1", label: "AI agent" },
];

const STACK = [
  "Next.js 16",
  "React 19",
  "Tailwind CSS 4",
  "Leaflet + Esri",
  "Browser Geolocation API",
  "Zoho Hackathon 2026",
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Nav */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
              ⚡
            </div>
            <span className="font-semibold text-white tracking-tight">
              <span className="sm:hidden">EV Charger</span>
              <span className="hidden sm:inline">EV Charger Station</span>
            </span>
          </div>

          <nav className="hidden sm:flex items-center gap-6 text-xs text-slate-300">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How it works
            </a>
            <a href="#statuses" className="hover:text-white transition-colors">
              Live status
            </a>
            <Link href="/maintenance" className="hover:text-white transition-colors">
              Maintenance
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <AuthNav />
            <Link
              href="/ev-stations"
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-600/20 transition-colors whitespace-nowrap"
            >
              <span className="sm:hidden">Live Map →</span>
              <span className="hidden sm:inline">Open Live Map →</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-slate-900">
          <div className="absolute inset-0 bg-[radial-gradient(55%_60%_at_50%_0%,rgba(16,185,129,0.16),transparent_65%)]" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-20 sm:py-24 text-center space-y-6">
            <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
              Zoho Developer Community Hackathon 2026
            </span>

            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white max-w-4xl mx-auto leading-tight">
              Find a charger that{" "}
              <span className="text-emerald-400">actually works</span> — before you drive there.
            </h1>

            <p className="text-slate-400 text-base sm:text-lg max-w-2xl mx-auto leading-relaxed">
              EV drivers waste time and battery driving to charging stations that are broken, offline
              or occupied. EV Charger Station shows live, trustworthy station status and reroutes
              you automatically the moment a charger fails.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href="/ev-stations"
                className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition-colors"
              >
                Open Live Map &amp; GPS →
              </Link>
              <a
                href="#how-it-works"
                className="px-5 py-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 text-slate-200 font-semibold text-sm transition-colors"
              >
                See how it works
              </a>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-3xl mx-auto pt-10">
              {STATS.map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl bg-slate-900/70 border border-slate-800 px-4 py-4"
                >
                  <div className="text-2xl sm:text-3xl font-bold text-white">{s.value}</div>
                  <div className="text-[11px] font-mono uppercase tracking-wide text-slate-400 mt-1">
                    {s.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 py-20 space-y-10">
          <div className="text-center space-y-2">
            <span className="text-xs font-mono uppercase text-indigo-400">Features</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Everything a driver needs, in one screen
            </h2>
            <p className="text-slate-400 text-sm max-w-2xl mx-auto">
              Built for EV drivers and charging station operators — from live status checks to
              repair tickets.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-2xl bg-slate-900 border border-slate-800 p-5 hover:border-emerald-500/40 transition-colors"
              >
                <div className="h-10 w-10 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-lg">
                  {f.icon}
                </div>
                <h3 className="font-semibold text-white text-sm mt-4">{f.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed mt-1.5">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-y border-slate-900 bg-slate-900/30">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20 space-y-10">
            <div className="text-center space-y-2">
              <span className="text-xs font-mono uppercase text-indigo-400">How it works</span>
              <h2 className="text-2xl sm:text-3xl font-bold text-white">
                From &ldquo;I need a charge&rdquo; to a working station
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
              {STEPS.map((s) => (
                <div
                  key={s.number}
                  className="rounded-2xl bg-slate-900 border border-slate-800 p-5 flex flex-col gap-3"
                >
                  <span className="text-xs font-mono font-bold text-emerald-400">{s.number}</span>
                  <h3 className="font-semibold text-white text-sm">{s.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{s.text}</p>
                </div>
              ))}
            </div>

            <p className="text-center text-xs text-slate-500 max-w-2xl mx-auto">
              Station data in this demo is simulated. The design is built to connect to real
              chargers through OCPP or public APIs later — state this clearly in the hackathon
              description and demo.
            </p>
          </div>
        </section>

        {/* Live statuses */}
        <section id="statuses" className="max-w-6xl mx-auto px-4 sm:px-6 py-20 space-y-10">
          <div className="text-center space-y-2">
            <span className="text-xs font-mono uppercase text-indigo-400">Live status</span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              A status you can trust — refreshed live
            </h2>
            <p className="text-slate-400 text-sm max-w-2xl mx-auto">
              Every station carries one of four states that update on the map and drive the
              agent&rsquo;s recommendation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {STATUSES.map((st) => (
              <div
                key={st.name}
                className={`rounded-2xl bg-slate-900 border ${st.ring} p-5 space-y-2`}
              >
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${st.dot}`} />
                  <span className="font-semibold text-white text-sm">{st.name}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{st.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
          <div className="rounded-3xl border border-emerald-500/30 bg-[radial-gradient(60%_120%_at_50%_0%,rgba(16,185,129,0.14),transparent_70%)] bg-slate-900 px-6 py-12 text-center space-y-4">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Ready to find a working charger?
            </h2>
            <p className="text-sm text-slate-400 max-w-xl mx-auto">
              Allow location access, pick your connector, and let the Zia Agent handle the rest —
              rerouting included.
            </p>
            <Link
              href="/ev-stations"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition-colors"
            >
              Open the Live Map &amp; GPS →
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            EV Charger Station Finder &amp; Zia Agent • Zoho Developer Community Hackathon 2026 ·{" "}
            <Link href="/maintenance" className="underline hover:text-slate-300">
              Maintenance console
            </Link>
          </span>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {STACK.map((t) => (
              <span
                key={t}
                className="px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-400"
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
