import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Clock,
  FileText,
  Mic,
  Monitor,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";

const FEATURES = [
  {
    icon: Mic,
    title: "Mic & Browser Tab Audio",
    desc: "Capture your microphone, a shared Chrome or Edge meeting tab, or both mixed seamlessly in real time.",
  },
  {
    icon: AudioLines,
    title: "Sub-2s Live Transcription",
    desc: "Continuous WebSocket audio chunking with interim updates, finalized segments, and measured stream latency.",
  },
  {
    icon: Users,
    title: "Speaker Diarization & Labels",
    desc: "Automatic voice separation with timestamps on every line, plus one-click speaker name assignment.",
  },
  {
    icon: Sparkles,
    title: "Gemini AI Meeting Intelligence",
    desc: "Generates structured executive summaries, key discussion points, agreed decisions, and verified action items.",
  },
  {
    icon: Share2,
    title: "Instant Read-Only Sharing",
    desc: "Create cryptographically secure, revocable public links with zero editing controls exposed to viewers.",
  },
  {
    icon: ShieldCheck,
    title: "Zero-Install Browser Native",
    desc: "Runs directly in desktop Google Chrome and Microsoft Edge with strict environment-level key isolation.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Create a Meeting",
    desc: "Name your session and select Microphone, Browser Tab Audio, or Both.",
  },
  {
    step: "02",
    title: "Stream & Transcribe Live",
    desc: "Watch timestamped, speaker-labeled transcripts appear in real time as you talk.",
  },
  {
    step: "03",
    title: "Generate AI Notes",
    desc: "Stop recording to extract concise summaries, decisions, and action items with Gemini.",
  },
  {
    step: "04",
    title: "Share One Clean Link",
    desc: "Copy a read-only link for teammates before your next back-to-back call starts.",
  },
];

export function LandingPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
      {/* Hero */}
      <section className="mx-auto max-w-4xl text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-medium text-cyan-300">
          <span>Binary Brains • Escape Velocity 2.0</span>
        </div>

        <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-white sm:text-6xl leading-[1.1]">
          Turn live meetings into{" "}
          <span className="text-cyan-400">structured, shareable notes</span> in seconds.
        </h1>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Vinxa Web listens through your microphone or shared Chrome/Edge browser tab, streams
          speaker-diarized transcripts under 2 seconds, and uses Gemini AI to extract summaries,
          decisions, and action items.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400 transition-colors"
          >
            Get Started
            <ArrowRight className="h-4 w-4" />
          </Link>
          <a
            href="#how-it-works"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-6 py-3.5 text-sm font-semibold text-slate-200 hover:border-slate-600 hover:text-white transition-colors"
          >
            How It Works
          </a>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Monitor className="h-4 w-4 text-cyan-400" />
            Desktop Chrome & Edge
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-cyan-400" />
            &lt; 2s Streaming Latency
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            No Extensions Required
          </span>
        </div>
      </section>

      {/* Preview Mock Window */}
      <section className="mx-auto mt-14 max-w-5xl rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-6 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <span className="text-sm font-semibold text-white">
              Example Output: Weekly Product & Engineering Sync
            </span>
          </div>
          <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-cyan-400">
            Listen. Understand. Summarize. Share.
          </span>
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live Diarized Transcript
            </div>
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-cyan-400">Speaker 1</span>
                  <span className="font-mono text-slate-500">00:00:04</span>
                </div>
                <p className="mt-1 text-slate-200">
                  &ldquo;We need to complete the frontend by Friday.&rdquo;
                </p>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-indigo-400">Speaker 2</span>
                  <span className="font-mono text-slate-500">00:00:09</span>
                </div>
                <p className="mt-1 text-slate-200">
                  &ldquo;I will handle backend API integration.&rdquo;
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <FileText className="h-3.5 w-3.5 text-cyan-400" />
              Structured AI Notes
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Team aligned on Friday frontend delivery while backend API integration proceeds in
              parallel.
            </p>
            <div className="space-y-1.5 text-xs">
              <div className="font-semibold text-emerald-400">Decisions</div>
              <p className="text-slate-300">• React + Vite will be used for the frontend.</p>
              <div className="pt-1 font-semibold text-amber-400">Action Items</div>
              <p className="text-slate-300">
                • Complete frontend — <span className="text-slate-400">Speaker 1 (Friday)</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="mt-20">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-white sm:text-3xl">
            Built for real-world back-to-back meetings
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Every module is engineered for low latency, clean persistence, and instant sharing.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 hover:border-slate-700 transition-colors"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-white">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="mt-20">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-white sm:text-3xl">How Vinxa Web Works</h2>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => (
            <div
              key={s.step}
              className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6"
            >
              <span className="font-mono text-xs font-bold text-cyan-400">STEP {s.step}</span>
              <h3 className="mt-2 text-base font-semibold text-white">{s.title}</h3>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
