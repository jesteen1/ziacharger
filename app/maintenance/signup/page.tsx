"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signUp, useAuth } from "@/app/api/authStore";
import { PASSWORD_HINT, checkPassword } from "@/app/api/passwordRules";
import VerifyOtpForm from "@/app/components/VerifyOtpForm";

const INPUT_CLASS =
  "w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500";

export default function MaintenanceSignupPage() {
  const router = useRouter();
  const { user, ready } = useAuth();

  // Step 1 — admin/maintenance password gate (verified by the server).
  const [adminPassword, setAdminPassword] = useState("");
  const [gateOk, setGateOk] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Step 2 — account details.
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

  async function handleGateSubmit(event: React.FormEvent) {
    event.preventDefault();
    setGateError(null);

    if (!adminPassword) {
      setGateError("Enter the maintenance access password.");
      return;
    }

    setGateBusy(true);
    try {
      const res = await fetch("/api/auth/maintenance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: adminPassword }),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) {
        setGateError(data.error ?? "Incorrect maintenance password.");
        return;
      }
      setGateOk(true);
      setAdminPassword("");
    } catch {
      setGateError("Unable to verify the maintenance password. Try again.");
    } finally {
      setGateBusy(false);
    }
  }

  async function handleSignup(event: React.FormEvent) {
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
      const result = await signUp({ name, email, password, role: "maintenance" });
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
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_50%_0%,rgba(245,158,11,0.12),transparent_65%)]" />

      <header className="relative border-b border-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-amber-600 flex items-center justify-center font-bold text-white shadow-lg shadow-amber-600/30">
              🛠
            </div>
            <span className="font-semibold text-white tracking-tight">ziacharger</span>
          </Link>
          <Link href="/login" className="text-xs text-slate-400 hover:text-white">
            ← Back to login
          </Link>
        </div>
      </header>

      <main className="relative flex-1 flex items-center justify-center px-4 sm:px-6 py-12">
        <div className="w-full max-w-md mx-auto rounded-3xl bg-slate-900/90 border border-slate-800 p-7 sm:p-8 shadow-2xl">
          <div className="mb-5">
            <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1 rounded-full">
              Maintenance team
            </span>
            <h1 className="text-2xl font-bold text-white mt-3">Create a maintenance account</h1>
            <p className="text-xs text-slate-400 mt-1">
              Staff accounts can open the maintenance console, see all tickets and close them.
            </p>
          </div>

          {ready && user ? (
            <div className="text-center space-y-4">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-amber-600 flex items-center justify-center text-2xl shadow-lg shadow-amber-600/30">
                🛠
              </div>
              <p className="text-xs text-slate-400">
                You&apos;re already signed in as{" "}
                <span className="text-slate-200 font-medium">{user.name}</span> ({user.email}).
              </p>
              <Link
                href={user.role === "maintenance" ? "/maintenance" : "/ev-stations"}
                className="block w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm"
              >
                {user.role === "maintenance" ? "Open Maintenance Console →" : "Open Live Map →"}
              </Link>
            </div>
          ) : pending ? (
            <VerifyOtpForm
              email={pending.email}
              initialExpiresAt={pending.expiresAt}
              initialEmailed={pending.emailed}
              onVerified={() => router.push("/maintenance")}
              onBack={() => setPending(null)}
            />
          ) : !gateOk ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] text-slate-400 leading-relaxed">
                <span className="font-semibold text-amber-300">Step 1 of 2:</span> enter the
                maintenance access password. It is checked on the server against the admin
                password before a staff account can be created.
              </div>

              {gateError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs"
                >
                  {gateError}
                </div>
              )}

              <form onSubmit={handleGateSubmit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="maintenance-admin-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Maintenance access password
                  </label>
                  <input
                    id="maintenance-admin-password"
                    name="maintenancePassword"
                    type="password"
                    autoComplete="off"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Admin password"
                    className={INPUT_CLASS}
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={gateBusy}
                  className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-amber-600/20 transition-colors"
                >
                  {gateBusy ? "Verifying…" : "Verify access password"}
                </button>
              </form>

              <p className="text-center text-xs text-slate-500">
                Not maintenance staff?{" "}
                <Link href="/signup" className="text-emerald-400 hover:text-emerald-300">
                  Create a normal account →
                </Link>
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-[11px] text-emerald-200">
                <span>
                  <span className="font-semibold">Step 2 of 2:</span> access verified — create
                  the staff account.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGateOk(false);
                    setGateError(null);
                  }}
                  className="text-emerald-300 underline hover:text-emerald-100 shrink-0"
                >
                  Change
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSignup} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="maint-signup-name"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Full name
                  </label>
                  <input
                    id="maint-signup-name"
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
                    htmlFor="maint-signup-email"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Work email
                  </label>
                  <input
                    id="maint-signup-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@example.com"
                    className={INPUT_CLASS}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="maint-signup-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="maint-signup-password"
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
                    htmlFor="maint-signup-confirm"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Confirm password
                  </label>
                  <input
                    id="maint-signup-confirm"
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
                  className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-amber-600/20 transition-colors"
                >
                  {busy ? "Creating maintenance account…" : "Create maintenance account"}
                </button>
              </form>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                After signup, the email is verified with a 6-digit code sent to the work email
                (the code is never shown on screen).
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="relative border-t border-slate-900 py-5 text-center text-xs text-slate-500">
        ziacharger • EV Charger Station • Maintenance team
      </footer>
    </div>
  );
}
