"use client";

import React from "react";
import type { PasswordStrength } from "@/app/api/passwordRules";

interface PasswordStrengthMeterProps {
  level: PasswordStrength;
}

interface StrengthUi {
  label: string;
  percent: number;
  barClass: string;
  textClass: string;
}

function getStrengthUi(level: PasswordStrength): StrengthUi {
  switch (level) {
    case "weak":
      return {
        label: "Weak",
        percent: 33,
        barClass: "bg-rose-500",
        textClass: "text-rose-400",
      };
    case "medium":
      return {
        label: "Medium",
        percent: 66,
        barClass: "bg-sky-500",
        textClass: "text-sky-400",
      };
    case "strong":
      return {
        label: "Strong",
        percent: 100,
        barClass: "bg-emerald-500",
        textClass: "text-emerald-400",
      };
    default:
      return {
        label: "Weak",
        percent: 33,
        barClass: "bg-rose-500",
        textClass: "text-rose-400",
      };
  }
}

export default function PasswordStrengthMeter({ level }: PasswordStrengthMeterProps) {
  const ui = getStrengthUi(level);

  return (
    <div
      data-testid="password-strength"
      data-level={level}
      data-percent={ui.percent}
      className="space-y-1.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[10px] font-mono font-semibold uppercase ${ui.textClass}`}>
          {ui.label}
        </span>
        <span className={`text-[10px] font-mono ${ui.textClass}`}>{ui.percent}%</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
        role="progressbar"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ui.percent}
      >
        <div
          data-testid="password-strength-bar"
          className={`h-full rounded-full transition-all duration-300 ${ui.barClass}`}
          style={{ width: `${ui.percent}%` }}
        />
      </div>
    </div>
  );
}
