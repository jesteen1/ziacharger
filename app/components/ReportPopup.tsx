"use client";

import React, { useEffect } from "react";

export type ReportPopupKind = "warning" | "success" | "error";

export interface ReportPopupData {
  kind: ReportPopupKind;
  title: string;
  message: string;
}

interface ReportPopupProps {
  popup: ReportPopupData | null;
  onClose: () => void;
}

interface PopupUi {
  icon: string;
  boxClass: string;
  iconClass: string;
  titleClass: string;
  messageClass: string;
  buttonClass: string;
}

function getPopupUi(kind: ReportPopupKind): PopupUi {
  switch (kind) {
    case "warning":
      return {
        icon: "⚠️",
        boxClass: "border-amber-500/50 bg-slate-900",
        iconClass: "bg-amber-500/15 border-amber-500/40 text-amber-300",
        titleClass: "text-amber-200",
        messageClass: "text-slate-200",
        buttonClass: "bg-amber-500 hover:bg-amber-400 text-slate-950",
      };
    case "success":
      return {
        icon: "✓",
        boxClass: "border-emerald-500/50 bg-slate-900",
        iconClass: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
        titleClass: "text-emerald-200",
        messageClass: "text-slate-200",
        buttonClass: "bg-emerald-600 hover:bg-emerald-500 text-white",
      };
    default:
      return {
        icon: "✕",
        boxClass: "border-rose-500/50 bg-slate-900",
        iconClass: "bg-rose-500/15 border-rose-500/40 text-rose-300",
        titleClass: "text-rose-200",
        messageClass: "text-slate-200",
        buttonClass: "bg-rose-600 hover:bg-rose-500 text-white",
      };
  }
}

export default function ReportPopup({ popup, onClose }: ReportPopupProps) {
  useEffect(() => {
    if (!popup) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [popup, onClose]);

  if (!popup) return null;

  const ui = getPopupUi(popup.kind);

  return (
    <div
      data-testid="report-popup"
      data-kind={popup.kind}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="report-popup-title"
        aria-describedby="report-popup-message"
        className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl shadow-black/40 ${ui.boxClass}`}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg ${ui.iconClass}`}
          >
            {ui.icon}
          </span>
          <div className="min-w-0 flex-1">
            <h3 id="report-popup-title" className={`text-base font-bold ${ui.titleClass}`}>
              {popup.title}
            </h3>
            <p
              id="report-popup-message"
              className={`mt-1 text-xs leading-relaxed ${ui.messageClass}`}
            >
              {popup.message}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close popup"
            className="text-slate-400 transition-colors hover:text-white"
          >
            ✕
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          className={`mt-5 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${ui.buttonClass}`}
        >
          OK
        </button>
      </div>
    </div>
  );
}
