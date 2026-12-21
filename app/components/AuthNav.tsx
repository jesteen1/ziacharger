"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { logOut, useAuth } from "@/app/api/authStore";

export default function AuthNav() {
  const { user, ready } = useAuth();
  const router = useRouter();

  if (!ready) {
    return (
      <span
        className="h-7 w-16 rounded-lg bg-slate-900/60 border border-slate-800"
        aria-hidden
      />
    );
  }

  if (!user) {
    return (
      <div className="flex items-center gap-1.5 text-xs">
        <Link
          href="/login"
          className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-emerald-500/50 text-slate-200 font-medium whitespace-nowrap"
        >
          Log in
        </Link>
        <Link
          href="/signup"
          className="hidden md:inline-flex px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
        >
          Sign up
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span
        className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 max-w-[170px]"
        title={`${user.email} · ${user.role === "maintenance" ? "Maintenance team" : "User"}`}
      >
        <span className="h-4 w-4 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[9px] font-bold shrink-0">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="truncate">{user.name}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          logOut();
          router.refresh();
        }}
        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-rose-500/50 text-slate-300 font-medium whitespace-nowrap"
      >
        Log out
      </button>
    </div>
  );
}
