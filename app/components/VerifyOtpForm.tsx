"use client";

import React, { useEffect, useState } from "react";
import { resendOtp, verifyOtp, type AuthUser } from "@/app/api/authStore";

interface VerifyOtpFormProps {
  email: string;
  initialExpiresAt: number;
  initialEmailed: boolean;
  onVerified: (user: AuthUser) => void;
  onBack: () => void;
}

export default function VerifyOtpForm({
  email,
  initialExpiresAt,
  initialEmailed,
  onVerified,
  onBack,
}: VerifyOtpFormProps) {
  const [code, setCode] = useState("");
  const [expiresAt, setExpiresAt] = useState(initialExpiresAt);
  const [emailed, setEmailed] = useState(initialEmailed);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const msLeft = Math.max(0, expiresAt - now);
  const mins = Math.floor(msLeft / 60000);
  const secs = Math.floor((msLeft % 60000) / 1000);
  const expired = msLeft <= 0;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const clean = code.replace(/\D/g, "");
    if (clean.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }

    setBusy(true);
    try {
      const user = await verifyOtp(email, clean);
      onVerified(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to verify the code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setError(null);
    setResending(true);
    try {
      const challenge = await resendOtp(email);
      setExpiresAt(challenge.expiresAt);
      setEmailed(challenge.emailed);
      setNow(Date.now());
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resend the code.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white shadow-lg shadow-emerald-600/30">
            ⚡
          </div>
          <span className="font-semibold text-white tracking-tight">ziacharger</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-full">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Email verification
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500">
        <span className="text-emerald-300">✓ Account created</span>
        <span className="text-slate-700">───</span>
        <span className="text-white">2 · Verify email</span>
        <span className="text-slate-700">───</span>
        <span>3 · Start driving</span>
      </div>

      <div>
        <span className="text-xs font-mono uppercase text-emerald-400">Verify email</span>
        <h2 className="text-2xl font-bold text-white mt-1">Enter your OTP</h2>
        <p className="text-xs text-slate-400 mt-1">
          {emailed ? (
            <>
              We sent a 6-digit code to{" "}
              <span className="text-slate-200 font-medium">{email}</span>.
            </>
          ) : (
            <>
              Enter the 6-digit code sent to{" "}
              <span className="text-slate-200 font-medium">{email}</span>.
            </>
          )}
        </p>
      </div>

      {emailed ? (
        <div
          data-testid="email-sent-notice"
          className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-[11px] text-emerald-200 leading-relaxed"
        >
          <span className="font-semibold">Check your inbox:</span> code sent to {email}. It
          expires in{" "}
          {expired ? (
            <span className="text-rose-300">this moment — resend a new code</span>
          ) : (
            <>
              {mins}:{String(secs).padStart(2, "0")}
            </>
          )}
          . Check spam if you don&apos;t see it.
        </div>
      ) : (
        <div
          data-testid="email-failed-notice"
          role="alert"
          className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-[11px] text-amber-200 leading-relaxed"
        >
          <span className="font-semibold">Email not sent:</span> we couldn&apos;t send the
          verification code to {email}. Tap <span className="font-semibold">Resend code</span>{" "}
          to try again. For security, the code is never shown on screen.
        </div>
      )}

      <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] text-slate-400 leading-relaxed">
        <span className="font-semibold text-slate-200">Verify to enter:</span> you must verify
        this email before using ziacharger — the map, stations and ticket data stay locked until
        your email is verified. Unverified signups expire after{" "}
        <strong className="text-slate-200">2 hours</strong>; each OTP is valid for{" "}
        <strong className="text-slate-200">10 minutes</strong> — use{" "}
        <strong className="text-slate-200">Resend code</strong> if it expires.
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
          <label htmlFor="otp-code" className="block text-xs font-medium text-slate-300">
            6-digit code
          </label>
          <input
            id="otp-code"
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="------"
            className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-800 text-center text-xl font-mono tracking-[0.5em] text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-emerald-600/20 transition-colors"
        >
          {busy ? "Verifying…" : "Verify email"}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={handleResend}
          disabled={resending}
          className="text-emerald-400 hover:text-emerald-300 font-medium disabled:opacity-60"
        >
          {resending ? "Sending new code…" : "Resend code"}
        </button>
        <button type="button" onClick={onBack} className="text-slate-400 hover:text-slate-200">
          ← Use a different email
        </button>
      </div>
    </div>
  );
}
