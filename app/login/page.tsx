"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { logIn, logOut, resendOtp, useAuth } from "@/app/api/authStore";
import VerifyOtpForm from "@/app/components/VerifyOtpForm";

const HIGHLIGHTS = [
  {
    icon: "📍",
    title: "Live GPS map",
    text: "Find working chargers near you, sorted by real distance.",
  },
  {
    icon: "🤖",
    title: "Zia Agent",
    text: "Ask for the nearest connector match and get rerouted automatically.",
  },
  {
    icon: "🎫",
    title: "Repair tickets",
    text: "Broken stations open tickets for the maintenance team.",
  },
];

const INPUT_CLASS =
  "w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500";

export default function LoginPage() {
  const router = useRouter();
  const { user, ready } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingVerify, setPendingVerify] = useState<{
    email: string;
    expiresAt: number;
    emailed: boolean;
  } | null>(null);
  const [authBackend, setAuthBackend] = useState<"mongodb" | "local" | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { backend?: string }) => {
        if (!cancelled) setAuthBackend(data.backend === "mongodb" ? "mongodb" : "local");
      })
      .catch(() => {
        if (!cancelled) setAuthBackend("local");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    setBusy(true);
    try {
      const loggedIn = await logIn({ email, password });
      router.push(loggedIn.role === "maintenance" ? "/maintenance" : "/ev-stations");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to log in. Please try again.";
      if (/not verified/i.test(message)) {
        try {
          const challenge = await resendOtp(email);
          setPendingVerify({
            email: email.trim().toLowerCase(),
            expiresAt: challenge.expiresAt,
            emailed: challenge.emailed,
          });
          setError(null);
        } catch (resendErr) {
          setError(resendErr instanceof Error ? resendErr.message : message);
        }
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_50%_0%,rgba(16,185,129,0.14),transparent_65%)]" />

      <header className="relative border-b border-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
              ⚡
            </div>
            <span className="font-semibold text-white tracking-tight">ziacharger</span>
          </Link>
          <Link href="/" className="text-xs text-slate-400 hover:text-white">
            ← Back to home
          </Link>
        </div>
      </header>

      <main className="relative flex-1 flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
          {/* Left intro panel (desktop) */}
          <div className="hidden lg:block space-y-6">
            <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
              Zoho Developer Community Hackathon 2026
            </span>
            <h1 className="text-4xl xl:text-5xl font-bold text-white leading-tight">
              Charge smarter.
              <br />
              <span className="text-emerald-400">Not harder.</span>
            </h1>
            <p className="text-slate-400 text-sm leading-relaxed max-w-md">
              Log in to find working EV chargers near you, report broken stations and let Zia
              Agent reroute you to the next available charger.
            </p>
            <div className="space-y-4">
              {HIGHLIGHTS.map((h) => (
                <div key={h.title} className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-base shrink-0">
                    {h.icon}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">{h.title}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{h.text}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Auth card */}
          <div className="w-full max-w-md mx-auto rounded-3xl bg-slate-900/90 border border-slate-800 p-7 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between gap-2 mb-4">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Auth state
              </span>
              <span
                data-testid="auth-backend-state"
                data-backend={authBackend ?? "checking"}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-mono ${
                  authBackend === "mongodb"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : authBackend === "local"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                      : "border-slate-700 bg-slate-950 text-slate-500"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    authBackend === "mongodb"
                      ? "bg-emerald-400"
                      : authBackend === "local"
                        ? "bg-amber-400"
                        : "bg-slate-500"
                  }`}
                />
                {authBackend === "mongodb"
                  ? "MongoDB backend"
                  : authBackend === "local"
                    ? "localStorage fallback"
                    : "Checking…"}
              </span>
            </div>
            {ready && user ? (
              <div className="text-center space-y-5">
                <div className="mx-auto h-14 w-14 rounded-2xl bg-emerald-600 flex items-center justify-center text-2xl shadow-lg shadow-emerald-600/30">
                  ⚡
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">You&apos;re logged in</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Signed in as <span className="text-slate-200 font-medium">{user.name}</span>{" "}
                    ({user.email})
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <Link
                    href={user.role === "maintenance" ? "/maintenance" : "/ev-stations"}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-lg shadow-emerald-600/20"
                  >
                    {user.role === "maintenance"
                      ? "Open Maintenance Console →"
                      : "Open Live Map →"}
                  </Link>
                  <button
                    type="button"
                    onClick={() => logOut()}
                    className="w-full py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-rose-500/50 text-slate-300 text-sm font-medium"
                  >
                    Log out
                  </button>
                </div>
              </div>
            ) : pendingVerify ? (
              <VerifyOtpForm
                email={pendingVerify.email}
                initialExpiresAt={pendingVerify.expiresAt}
                initialEmailed={pendingVerify.emailed}
                onVerified={(verified) =>
                  router.push(verified.role === "maintenance" ? "/maintenance" : "/ev-stations")
                }
                onBack={() => setPendingVerify(null)}
              />
            ) : (
              <div className="space-y-6">
                <div>
                  <span className="text-xs font-mono uppercase text-emerald-400">
                    Welcome back
                  </span>
                  <h2 className="text-2xl font-bold text-white mt-1">Log in to ziacharger</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Use your ziacharger account email and password.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs"
                  >
                    {error}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Email
                    </label>
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={INPUT_CLASS}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`${INPUT_CLASS} pr-16`}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 hover:text-white"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? "HIDE" : "SHOW"}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-emerald-600/20 transition-colors"
                  >
                    {busy ? "Logging in…" : "Log in"}
                  </button>
                </form>

                <p className="text-center text-xs text-slate-400">
                  New to ziacharger?{" "}
                  <Link
                    href="/signup"
                    className="text-emerald-400 hover:text-emerald-300 font-medium"
                  >
                    Create an account →
                  </Link>
                </p>

                <p className="text-center text-[11px] text-slate-500">
                  Maintenance team?{" "}
                  <Link
                    href="/maintenance/signup"
                    className="text-amber-400 hover:text-amber-300 underline hover:text-amber-200"
                  >
                    Maintainer sign up →
                  </Link>
                </p>

                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] text-slate-500 leading-relaxed">
                  {authBackend === "mongodb" ? (
                    <>
                      <span className="text-emerald-300 font-medium">MongoDB backend</span> —
                      accounts are stored in the <code>users</code> collection; email
                      verification is required before entering the map.
                    </>
                  ) : authBackend === "local" ? (
                    <>
                      <span className="text-amber-300 font-medium">localStorage fallback</span> —
                      MongoDB is unavailable, so accounts stay in this browser only. Do not use
                      a real password.
                    </>
                  ) : (
                    <>Checking which auth backend is active…</>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="relative border-t border-slate-900 py-5 text-center text-xs text-slate-500">
        ziacharger • EV Charger Station
      </footer>
    </div>
  );
}
