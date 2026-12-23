"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signUp, useAuth } from "@/app/api/authStore";
import { PASSWORD_HINT, checkPassword } from "@/app/api/passwordRules";
import VerifyOtpForm from "@/app/components/VerifyOtpForm";

const HIGHLIGHTS = [
  {
    icon: "⚡",
    title: "Live charger status",
    text: "Available, Charging, Faulty or Offline — see it before you drive.",
  },
  {
    icon: "🔁",
    title: "Automatic rerouting",
    text: "If a charger fails, Zia Agent sends you to the next working one.",
  },
  {
    icon: "👍",
    title: "Driver reports",
    text: "Report a charger as worked or broken — 10 broken reports flag it as Faulty.",
  },
];

const INPUT_CLASS =
  "w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500";

export default function SignupPage() {
  const router = useRouter();
  const { user, ready } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    email: string;
    expiresAt: number;
    emailed: boolean;
  } | null>(null);
  const passwordCheck = checkPassword(password);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || !password || !confirm) {
      setError("Please fill in all fields.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match. Please re-enter them.");
      return;
    }
    if (!passwordCheck.valid) {
      setError(passwordCheck.error ?? "Password does not meet the requirements.");
      return;
    }

    setBusy(true);
    try {
      const result = await signUp({ name, email, password });
      setPending({
        email: result.user.email,
        expiresAt: result.expiresAt,
        emailed: result.emailed,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create the account.");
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
              Never drive to a
              <br />
              <span className="text-emerald-400">broken charger</span> again.
            </h1>
            <p className="text-slate-400 text-sm leading-relaxed max-w-md">
              Create a free account to track live charging station status, get instant reroutes
              and report chargers that don&apos;t work.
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
            {ready && user ? (
              <div className="text-center space-y-5">
                <div className="mx-auto h-14 w-14 rounded-2xl bg-emerald-600 flex items-center justify-center text-2xl shadow-lg shadow-emerald-600/30">
                  ⚡
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">You&apos;re already registered</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Signed in as <span className="text-slate-200 font-medium">{user.name}</span>{" "}
                    ({user.email})
                  </p>
                </div>
                <Link
                  href={user.role === "maintenance" ? "/maintenance" : "/ev-stations"}
                  className="block w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-lg shadow-emerald-600/20"
                >
                  {user.role === "maintenance" ? "Open Maintenance Console →" : "Open Live Map →"}
                </Link>
              </div>
            ) : pending ? (
              <VerifyOtpForm
                email={pending.email}
                initialExpiresAt={pending.expiresAt}
                initialEmailed={pending.emailed}
                onVerified={() => router.push("/ev-stations")}
                onBack={() => setPending(null)}
              />
            ) : (
              <div className="space-y-6">
                <div>
                  <span className="text-xs font-mono uppercase text-emerald-400">
                    Get started
                  </span>
                  <h2 className="text-2xl font-bold text-white mt-1">Create your account</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    One account for the map, reports and repair ticket updates.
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
                      htmlFor="signup-name"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Full name
                    </label>
                    <input
                      id="signup-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your name"
                      className={INPUT_CLASS}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-email"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Email
                    </label>
                    <input
                      id="signup-email"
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
                      htmlFor="signup-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="signup-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="8+ chars + 1 special character"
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
                    <p className="text-[10px] text-slate-500">{PASSWORD_HINT}</p>
                    {password && (
                      <p
                        data-testid="password-strength"
                        data-level={passwordCheck.level}
                        className={`text-[10px] font-mono ${
                          passwordCheck.level === "strong"
                            ? "text-emerald-400"
                            : passwordCheck.level === "medium"
                              ? "text-amber-400"
                              : "text-rose-400"
                        }`}
                      >
                        Strength:{" "}
                        <span className="font-semibold uppercase">{passwordCheck.level}</span>
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-confirm"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Confirm password
                    </label>
                    <input
                      id="signup-confirm"
                      name="confirmPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      placeholder="Re-enter your password"
                      className={INPUT_CLASS}
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-emerald-600/20 transition-colors"
                  >
                    {busy ? "Creating account…" : "Create account"}
                  </button>
                </form>

                <p className="text-center text-xs text-slate-400">
                  Already have an account?{" "}
                  <Link href="/login" className="text-emerald-400 hover:text-emerald-300 font-medium">
                    Log in →
                  </Link>
                </p>

                <p className="text-center text-[11px] text-slate-500">
                  Maintenance team?{" "}
                  <Link
                    href="/maintenance/signup"
                    className="text-amber-400 hover:text-amber-300 font-medium"
                  >
                    Create a maintenance account →
                  </Link>
                </p>

                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] text-slate-500 leading-relaxed">
                  Accounts are stored in MongoDB (<code>users</code> collection) when the database
                  is reachable; otherwise this browser&apos;s localStorage is used as a fallback.
                  Email verification is required before entering the map.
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
