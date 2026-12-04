import React, { useEffect, useRef } from "react";
import { AlertTriangle, Eye, EyeOff, Monitor, ScanFace, Users, Volume2 } from "lucide-react";
import { formatTimestamp } from "../utils/format";

function formatReason(reason) {
  switch (reason) {
    case "SCREEN_SHARE_NO_TILES":
      return "Screen share active without visible gallery tiles";
    case "MULTIPLE_SIMULTANEOUS_SPEAKERS":
      return "Multiple speakers highlighted simultaneously";
    case "NO_ACTIVE_BORDER_DETECTED":
      return "No active-speaker highlight border detected";
    case "OCR_PENDING_OR_UNREADABLE":
    case "OCR_UNREADABLE":
      return "Tile highlighted, reading participant nameplate...";
    default:
      return "Awaiting clear visual speaker signal";
  }
}

export function VisualSpeakerPanel({
  enabled,
  onToggleEnabled,
  platformMode,
  onPlatformModeChange,
  fps,
  onFpsChange,
  isTabActive,
  videoStream,
  visualState,
}) {
  const previewCanvasRef = useRef(null);
  const videoRef = useRef(null);

  useEffect(() => {
    if (!videoStream || !enabled) {
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      return;
    }

    const vid = document.createElement("video");
    vid.muted = true;
    vid.playsInline = true;
    vid.srcObject = videoStream;
    vid.play().catch(() => {});
    videoRef.current = vid;

    let rafId = null;
    const drawOverlay = () => {
      const canvas = previewCanvasRef.current;
      if (canvas && vid.readyState >= 2 && vid.videoWidth > 0) {
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;
        ctx.drawImage(vid, 0, 0, w, h);

        const tiles = visualState?.active?.tiles || [];
        const activeTile = visualState?.active?.activeTile;

        for (const t of tiles) {
          const isMain = activeTile && activeTile.tileKey === t.tileKey;
          const x = t.box.x * w;
          const y = t.box.y * h;
          const bw = t.box.w * w;
          const bh = t.box.h * h;

          ctx.strokeStyle = isMain ? "#22d3ee" : "rgba(148, 163, 184, 0.5)";
          ctx.lineWidth = isMain ? 2.5 : 1;
          ctx.strokeRect(x, y, bw, bh);

          if (t.nameplateBox) {
            ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(
              t.nameplateBox.x * w,
              t.nameplateBox.y * h,
              t.nameplateBox.w * w,
              t.nameplateBox.h * h
            );
          }
        }
      }
      rafId = requestAnimationFrame(drawOverlay);
    };
    rafId = requestAnimationFrame(drawOverlay);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vid.srcObject = null;
      videoRef.current = null;
    };
  }, [videoStream, enabled, visualState]);

  const active = visualState?.active;
  const participants = visualState?.participants || [];
  const isUncertain = !active?.speakerName || active.speakerName === "Speaker uncertain";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
            <ScanFace className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Automatic Visual Speaker ID (Zoom / Meet / Teams)
            </h2>
            <p className="text-[11px] text-slate-400">
              Web Worker border detection + Tesseract.js nameplate OCR — zero extensions required
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={platformMode}
            onChange={(e) => onPlatformModeChange(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            aria-label="Meeting platform visual profile"
          >
            <option value="auto">Auto-Detect Platform</option>
            <option value="zoom">Zoom (Browser)</option>
            <option value="google_meet">Google Meet</option>
            <option value="ms_teams">Microsoft Teams (Browser)</option>
          </select>

          <select
            value={fps}
            onChange={(e) => onFpsChange(Number(e.target.value))}
            className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            aria-label="Frame sampling rate"
          >
            <option value={1}>1 FPS (Low CPU)</option>
            <option value={2}>2 FPS (Balanced)</option>
            <option value={4}>4 FPS (Fast)</option>
          </select>

          <button
            type="button"
            onClick={() => onToggleEnabled(!enabled)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
              enabled
                ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-200"
                : "border-slate-700 bg-slate-950 text-slate-400"
            }`}
          >
            {enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {enabled ? "Active" : "Paused"}
          </button>
        </div>
      </div>

      {!isTabActive ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-4 text-xs text-slate-400">
          <Monitor className="h-4 w-4 text-slate-500 shrink-0" />
          <span>
            Select <strong>Browser Tab Audio</strong> or <strong>Mic + Browser Tab</strong> and
            start recording to share your Zoom, Google Meet, or Teams tab for automatic visual
            speaker identification.
          </span>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Live Tab Preview + Detection Overlay */}
          <div className="lg:col-span-5 space-y-2">
            <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950 aspect-video">
              <canvas
                ref={previewCanvasRef}
                width={480}
                height={270}
                className="h-full w-full object-contain"
              />
              <div className="absolute left-2.5 top-2.5 rounded-md bg-slate-950/80 px-2 py-0.5 text-[10px] font-medium text-cyan-300 border border-slate-800">
                {active?.detectedPlatform && active.detectedPlatform !== "generic"
                  ? `Detected: ${active.detectedPlatform.replace("_", " ")}`
                  : "Scanning meeting layout..."}
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Cyan box = detected active speaker tile · Amber box = OCR nameplate ROI
            </p>
          </div>

          {/* Current Active Speaker + Extracted Participant Registry */}
          <div className="lg:col-span-7 space-y-4">
            {/* Active Speaker Status Box */}
            <div
              className={`rounded-xl border p-4 ${
                isUncertain
                  ? "border-amber-500/35 bg-amber-500/5"
                  : "border-emerald-500/40 bg-emerald-500/10"
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider text-slate-400">
                  Current Active Speaker
                </span>
                {!isUncertain ? (
                  <span className="font-mono text-emerald-300 font-semibold">
                    {Math.round((active.confidence || 0) * 100)}% confidence
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Uncertain
                  </span>
                )}
              </div>

              <div className="mt-2 flex items-center gap-2.5">
                {!isUncertain && <Volume2 className="h-5 w-5 text-emerald-400 animate-pulse" />}
                <span className="text-lg font-bold text-white">
                  {active?.speakerName || "Speaker uncertain"}
                </span>
              </div>

              {isUncertain && (
                <p className="mt-1 text-xs text-amber-200/80">{formatReason(active?.reason)}</p>
              )}
            </div>

            {/* Detected Participant Registry */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Users className="h-3.5 w-3.5 text-cyan-400" />
                OCR Participant Registry ({participants.length})
              </div>
              {participants.length === 0 ? (
                <p className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-500">
                  No participant nameplates extracted yet. Keep gallery/speaker tiles visible in the
                  shared meeting tab.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {participants.map((p) => (
                    <div
                      key={p.tileKey}
                      className={`rounded-xl border p-2.5 text-xs ${
                        p.isActive
                          ? "border-cyan-400/60 bg-cyan-500/10"
                          : "border-slate-800 bg-slate-950/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">
                          {p.participantName}
                        </span>
                        {p.isActive && (
                          <span className="rounded-full bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                            Speaking
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>OCR {Math.round((p.ocrConfidence || 0) * 100)}%</span>
                        <span className="font-mono">
                          Last: {formatTimestamp(p.lastActiveAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
