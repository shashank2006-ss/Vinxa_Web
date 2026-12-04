import React, { useEffect, useRef } from "react";

export function AudioWaveform({ frequencyData, isRecording, isPaused }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const barCount = 48;
    const gap = 4;
    const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
    const centerY = height / 2;

    for (let i = 0; i < barCount; i++) {
      let amplitude = 0.06;
      if (isRecording && !isPaused && frequencyData && frequencyData.length > 0) {
        const binIndex = Math.min(
          frequencyData.length - 1,
          Math.floor((i / barCount) * (frequencyData.length * 0.75))
        );
        amplitude = Math.max(0.08, frequencyData[binIndex] / 255);
      } else if (isPaused) {
        amplitude = 0.08;
      }

      const barHeight = Math.max(4, amplitude * (height - 8));
      const x = i * (barWidth + gap);
      const y = centerY - barHeight / 2;

      if (isRecording && !isPaused) {
        ctx.fillStyle = amplitude > 0.55 ? "#22d3ee" : "#0ea5e9";
      } else if (isPaused) {
        ctx.fillStyle = "#f59e0b";
      } else {
        ctx.fillStyle = "rgba(148, 163, 184, 0.25)";
      }

      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 999);
      ctx.fill();
    }

    ctx.restore();
  }, [frequencyData, isRecording, isPaused]);

  return (
    <div className="relative h-20 w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
      <canvas ref={canvasRef} className="h-full w-full" />
      <div className="pointer-events-none absolute right-3 top-2 flex items-center gap-1.5 text-[11px] font-medium">
        {isRecording && !isPaused ? (
          <span className="flex items-center gap-1.5 text-cyan-400">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
            Live Audio Signal
          </span>
        ) : isPaused ? (
          <span className="text-amber-400">Paused</span>
        ) : (
          <span className="text-slate-500">Idle</span>
        )}
      </div>
    </div>
  );
}
