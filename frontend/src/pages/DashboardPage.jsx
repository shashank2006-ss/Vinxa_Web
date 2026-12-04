import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import {
  AlertTriangle,
  Calendar,
  Clock,
  FileText,
  FolderOpen,
  Loader2,
  Mic,
  Monitor,
  Plus,
  Radio,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import {
  createMeeting,
  deleteMeeting,
  extractApiError,
  listMeetings,
} from "../services/api";
import {
  formatDateTime,
  formatDurationHuman,
  getAudioSourceLabel,
  SUPPORTED_LANGUAGES,
} from "../utils/format";
import { useToast } from "../context/ToastContext";
import { ConfirmDialog } from "../components/ConfirmDialog";

export function DashboardPage() {
  const navigate = useNavigate();
  const { health } = useOutletContext() || {};
  const { addToast } = useToast();

  const [meetings, setMeetings] = useState([]);
  const [stats, setStats] = useState({ totalMeetings: 0, totalDurationSeconds: 0 });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  // Create form state
  const [title, setTitle] = useState("");
  const [audioSource, setAudioSource] = useState("microphone");
  const [language, setLanguage] = useState("en-US");

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadMeetings = useCallback(
    async (queryStr = "") => {
      setLoading(true);
      try {
        const data = await listMeetings(queryStr);
        setMeetings(data.meetings || []);
        setStats(data.stats || { totalMeetings: 0, totalDurationSeconds: 0 });
      } catch (err) {
        addToast({
          type: "error",
          title: "Failed to load meetings",
          message: extractApiError(err).message,
        });
      } finally {
        setLoading(false);
      }
    },
    [addToast]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      loadMeetings(search);
    }, 200);
    return () => clearTimeout(t);
  }, [search, loadMeetings]);

  const handleCreate = async (e, startImmediately = false) => {
    e.preventDefault();
    const cleanTitle =
      title.trim() || `Meeting — ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    setCreating(true);
    try {
      const meeting = await createMeeting({
        title: cleanTitle,
        audioSource,
        language,
      });
      addToast({
        type: "success",
        title: "Meeting created",
        message: `"${meeting.title}" is ready.`,
      });
      navigate(`/meetings/${meeting.id}/record`, {
        state: { autoStart: startImmediately },
      });
    } catch (err) {
      addToast({
        type: "error",
        title: "Could not create meeting",
        message: extractApiError(err).message,
      });
    } finally {
      setCreating(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMeeting(deleteTarget.id);
      addToast({
        type: "success",
        title: "Meeting deleted",
        message: `"${deleteTarget.title}" was removed.`,
      });
      setDeleteTarget(null);
      loadMeetings(search);
    } catch (err) {
      addToast({
        type: "error",
        title: "Delete failed",
        message: extractApiError(err).message,
      });
    }
  };

  const sttReady = health?.capabilities?.stt?.ready;
  const aiReady = health?.capabilities?.ai?.ready;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      {/* Credential configuration notice if missing */}
      {health && (!sttReady || !aiReady) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">External Service Credentials Required for Cloud STT / AI</p>
            <p className="mt-1 text-xs text-amber-200/90 leading-relaxed">
              {!sttReady && (
                <span>
                  Set <code className="rounded bg-slate-900 px-1.5 py-0.5">DEEPGRAM_API_KEY</code>{" "}
                  (recommended for live diarization) or{" "}
                  <code className="rounded bg-slate-900 px-1.5 py-0.5">GEMINI_API_KEY</code> in{" "}
                  <code className="rounded bg-slate-900 px-1.5 py-0.5">.env</code> for real-time
                  streaming transcription.{" "}
                </span>
              )}
              {!aiReady && (
                <span>
                  Set <code className="rounded bg-slate-900 px-1.5 py-0.5">GEMINI_API_KEY</code>{" "}
                  for Gemini 4 Hydrogen meeting summaries, decisions, and action items.
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Top Row: Stats + Create Meeting */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Stats Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
              <span>Total Meetings</span>
              <FolderOpen className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="mt-4 text-3xl font-bold text-white">{stats.totalMeetings}</div>
            <p className="mt-1 text-xs text-slate-400">Stored in PostgreSQL</p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
              <span>Total Recording Time</span>
              <Clock className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-4 text-3xl font-bold text-white">
              {formatDurationHuman(stats.totalDurationSeconds)}
            </div>
            <p className="mt-1 text-xs text-slate-400">Cumulative captured duration</p>
          </div>
        </div>

        {/* Create New Meeting */}
        <form
          onSubmit={(e) => handleCreate(e, false)}
          className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Create New Meeting</h2>
            <span className="text-xs text-slate-400">Ready for Chrome & Edge</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Meeting title (e.g. Sprint Sync)"
              className="sm:col-span-3 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />

            <select
              value={audioSource}
              onChange={(e) => setAudioSource(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              aria-label="Audio Source"
            >
              <option value="microphone">Microphone</option>
              <option value="browser_tab">Browser Tab Audio</option>
              <option value="both">Mic + Browser Tab</option>
            </select>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              aria-label="Language"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={creating}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
              >
                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Create
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={(e) => handleCreate(e, true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <Radio className="h-3.5 w-3.5" />
                Start Recording
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Search & Recent / Meeting History */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Recent Meetings & History</h2>
            <p className="text-xs text-slate-400">
              Search across meeting titles, transcripts, and AI summaries
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search meetings..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-20 animate-pulse rounded-xl border border-slate-800 bg-slate-900/70"
              />
            ))}
          </div>
        ) : meetings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 py-14 text-center">
            <Mic className="mx-auto h-8 w-8 text-slate-600" />
            <p className="mt-3 text-sm font-medium text-slate-300">
              {search ? "No meetings match your search." : "No meetings recorded yet."}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Create a new meeting above and start recording with your microphone or browser tab.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/40">
            {meetings.map((m) => (
              <div
                key={m.id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-900/40 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/meetings/${m.id}/notes`}
                      className="truncate text-base font-semibold text-white hover:text-cyan-400 transition-colors"
                    >
                      {m.title}
                    </Link>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-300">
                      {m.recordingStatus}
                    </span>
                    {m.hasSummary && (
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        AI Notes Ready
                      </span>
                    )}
                    {m.hasActiveShare && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                        <Share2 className="h-3 w-3" />
                        Shared
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-500" />
                      {formatDateTime(m.createdAt)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-slate-500" />
                      {formatDurationHuman(m.duration)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {m.audioSource === "browser_tab" ? (
                        <Monitor className="h-3.5 w-3.5 text-slate-500" />
                      ) : (
                        <Mic className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      {getAudioSourceLabel(m.audioSource)}
                    </span>
                    <span>{m.transcriptCount} segments</span>
                    <span>{m.actionItemCount} action items</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/meetings/${m.id}/record`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white"
                  >
                    <Radio className="h-3.5 w-3.5 text-cyan-400" />
                    Record
                  </Link>
                  <Link
                    to={`/meetings/${m.id}/notes`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    <FileText className="h-3.5 w-3.5 text-emerald-400" />
                    Notes
                  </Link>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(m)}
                    className="rounded-xl border border-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                    aria-label={`Delete ${m.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Meeting"
        message={`Are you sure you want to permanently delete "${deleteTarget?.title}" along with its transcripts, AI summary, action items, and share links?`}
        confirmLabel="Delete Meeting"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
