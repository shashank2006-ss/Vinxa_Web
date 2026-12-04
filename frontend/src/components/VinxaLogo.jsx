import React from "react";

export function VinxaLogo({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/30 shadow-sm">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4.5 6.5L10.8 18.5C11.3 19.4 12.7 19.4 13.2 18.5L19.5 6.5"
            stroke="#22d3ee"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="19" cy="6.5" r="2.2" fill="#38bdf8" />
        </svg>
      </div>
      <div className="leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="text-base font-bold tracking-tight text-white">Vinxa</span>
          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300 border border-cyan-500/25">
            Web
          </span>
        </div>
        {!compact && (
          <p className="text-[11px] text-slate-400">Listen. Understand. Summarize. Share.</p>
        )}
      </div>
    </div>
  );
}
