import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  ListChecks,
  Lock,
  MessageSquareText,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { extractApiError, getSharedMeeting } from "../services/api";
import { formatDateTime, formatDurationHuman, formatTimestamp } from "../utils/format";
import { VinxaLogo } from "../components/VinxaLogo";
import { IdentificationBadge } from "../components/SpeakerManagementPanel";

export function SharedNotesPage() {
  const { token } = useParams();
  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    setLoading(true);
    setError(null);
    getSharedMeeting(token)
      .then(setMeeting)
      .catch((err) => setError(extractApiError(err, "Unable to load shared meeting notes.")))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070d18] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-3xl space-y-4">
          <div className="h-12 w-48 animate-pulse rounded-xl bg-slate-800" />
          <div className="h-48 animate-pulse rounded-2xl bg-slate-900" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-900" />
        </div>
      </div>
    );
  }

  if (error || !meeting) {
    return (
      <div className="min-h-screen bg-[#070d18] text-slate-100 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 text-center shadow-2xl">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-4 text-lg font-bold text-white">Shared Notes Unavailable</h1>
          <p className="mt-2 text-sm text-slate-300">
            {error?.message || "This sharing link is invalid, expired, or has been revoked."}
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500"
          >
            Go to Vinxa Web
          </Link>
        </div>
      </div>
    );
  }

  const filteredTranscripts = (meeting.transcripts || []).filter((t) =>
    search.trim()
      ? t.text.toLowerCase().includes(search.toLowerCase()) ||
        t.speakerName.toLowerCase().includes(search.toLowerCase())
      : true
  );

  return (
    <div className="min-h-screen bg-[#070d18] text-slate-100">
      <header className="border-b border-slate-800/80 bg-[#070d18]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to="/">
            <VinxaLogo compact />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-300">
            <Lock className="h-3.5 w-3.5 text-cyan-400" />
            Read-Only Shared Notes
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        {/* Header Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <h1 className="text-2xl font-bold text-white sm:text-3xl">{meeting.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-cyan-400" />
              {formatDateTime(meeting.createdAt)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-cyan-400" />
              Duration: {formatDurationHuman(meeting.duration)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-cyan-400" />
              {(meeting.speakers || []).length} Speakers
            </span>
          </div>
        </section>

        {/* AI Summary */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            AI Summary
          </div>
          {meeting.summary ? (
            <p className="text-sm leading-relaxed text-slate-200">{meeting.summary.summary}</p>
          ) : (
            <p className="text-sm text-slate-400">No AI summary has been generated for this meeting.</p>
          )}
        </section>

        {/* Key Points & Decisions */}
        {meeting.summary && (
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <FileText className="h-4 w-4 text-indigo-400" />
                Key Discussion Points
              </div>
              {meeting.summary.keyPoints?.length > 0 ? (
                <ul className="space-y-2 text-sm text-slate-300">
                  {meeting.summary.keyPoints.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No key discussion points recorded.</p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Important Decisions
              </div>
              {meeting.summary.decisions?.length > 0 ? (
                <ul className="space-y-2 text-sm text-slate-300">
                  {meeting.summary.decisions.map((dec, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                      <span>{dec}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No explicit decisions extracted.</p>
              )}
            </section>
          </div>
        )}

        {/* Action Items */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ListChecks className="h-4 w-4 text-amber-400" />
            Action Items
          </div>
          {meeting.actionItems?.length > 0 ? (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/50">
              {meeting.actionItems.map((item, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="text-sm text-slate-200">{item.task}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                      {item.assignee || "Unassigned"}
                    </span>
                    {item.deadline && (
                      <span className="rounded-md bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-amber-300">
                        Due: {item.deadline}
                      </span>
                    )}
                    <span className="rounded-md bg-slate-900 border border-slate-700 px-2 py-0.5 capitalize text-slate-400">
                      {item.status.replace("_", " ")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No action items recorded.</p>
          )}
        </section>

        {/* Full Transcript */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <MessageSquareText className="h-4 w-4 text-cyan-400" />
              Complete Transcript
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter transcript..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredTranscripts.length === 0 ? (
            <p className="text-xs text-slate-500">No transcript segments available.</p>
          ) : (
            <div className="space-y-3">
              {filteredTranscripts.map((seg, i) => (
                <div
                  key={i}
                  className={`rounded-xl border p-3.5 ${
                    seg.isHighlighted
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-slate-800/80 bg-slate-950/60"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold" style={{ color: seg.colorHex || "#22d3ee" }}>
                      {seg.speakerName} –{" "}
                      <span className="font-mono text-slate-400">
                        {formatTimestamp(seg.startTime)}
                      </span>
                    </span>
                    <IdentificationBadge
                      method={seg.identificationMethod}
                      confidence={seg.confidence}
                    />
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
                    &ldquo;{seg.text}&rdquo;
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
