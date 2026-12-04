import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Link2Off,
  ListChecks,
  Loader2,
  MessageSquareText,
  Mic,
  Radio,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import {
  createShareLink,
  deleteMeeting,
  extractApiError,
  getMeeting,
  reassignSegmentSpeaker,
  renameSpeaker,
  revokeShareLink,
  summarizeMeeting,
  toggleHighlight,
  updateActionItem,
} from "../services/api";
import {
  formatDateTime,
  formatDurationHuman,
  getAudioSourceLabel,
} from "../utils/format";
import { useToast } from "../context/ToastContext";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TranscriptSegmentCard } from "../components/TranscriptSegmentCard";
import { SpeakerManagementPanel } from "../components/SpeakerManagementPanel";

export function MeetingNotesPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [summarizing, setSummarizing] = useState(false);
  const [aiError, setAiError] = useState(location.state?.aiNotice || null);

  // Sharing state
  const [shareUrl, setShareUrl] = useState("");
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // Transcript filter state
  const [transcriptSearch, setTranscriptSearch] = useState("");
  const [onlyHighlighted, setOnlyHighlighted] = useState(false);

  const audioBlobUrl = location.state?.audioBlobUrl || null;

  const loadMeeting = useCallback(async () => {
    setLoading(true);
    try {
      const m = await getMeeting(id);
      setMeeting(m);
    } catch (err) {
      addToast({
        type: "error",
        title: "Meeting not found",
        message: extractApiError(err).message,
      });
      navigate("/dashboard");
    } finally {
      setLoading(false);
    }
  }, [id, addToast, navigate]);

  useEffect(() => {
    loadMeeting();
  }, [loadMeeting]);

  const handleGenerateAiNotes = async () => {
    setSummarizing(true);
    setAiError(null);
    try {
      await summarizeMeeting(id);
      await loadMeeting();
      addToast({
        type: "success",
        title: "AI Notes Updated",
        message: "Summary, key points, decisions, and action items saved.",
      });
    } catch (err) {
      const apiErr = extractApiError(err, "AI summarization failed.");
      setAiError(apiErr.message);
      addToast({ type: "error", title: "AI Summarization Failed", message: apiErr.message });
    } finally {
      setSummarizing(false);
    }
  };

  const handleActionStatusChange = async (actionId, nextStatus) => {
    try {
      await updateActionItem(id, actionId, nextStatus);
      setMeeting((prev) => ({
        ...prev,
        actionItems: prev.actionItems.map((a) =>
          a.id === actionId ? { ...a, status: nextStatus } : a
        ),
      }));
    } catch (err) {
      addToast({ type: "error", title: "Update failed", message: extractApiError(err).message });
    }
  };

  const handleToggleHighlight = async (segmentId) => {
    try {
      const res = await toggleHighlight(id, segmentId);
      setMeeting((prev) => ({
        ...prev,
        transcripts: prev.transcripts.map((t) =>
          t.id === segmentId ? { ...t, isHighlighted: res.isHighlighted } : t
        ),
      }));
    } catch (err) {
      addToast({ type: "error", title: "Highlight failed", message: extractApiError(err).message });
    }
  };

  const handleGenerateShare = async () => {
    setSharing(true);
    try {
      const res = await createShareLink(id);
      const url = `${window.location.origin}/shared/${res.token}`;
      setShareUrl(url);
      setMeeting((prev) => ({
        ...prev,
        shareStatus: { isActive: true, createdAt: res.createdAt, expiresAt: res.expiresAt },
      }));
      addToast({
        type: "success",
        title: "Shareable Link Created",
        message: "Anyone with this link can view read-only notes.",
      });
    } catch (err) {
      addToast({ type: "error", title: "Share failed", message: extractApiError(err).message });
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    addToast({ type: "success", title: "Link copied to clipboard" });
  };

  const handleRevokeShare = async () => {
    try {
      await revokeShareLink(id);
      setShareUrl("");
      setRevokeConfirmOpen(false);
      setMeeting((prev) => ({ ...prev, shareStatus: { isActive: false } }));
      addToast({ type: "success", title: "Sharing link revoked" });
    } catch (err) {
      addToast({ type: "error", title: "Revoke failed", message: extractApiError(err).message });
    }
  };

  const handleDeleteMeeting = async () => {
    try {
      await deleteMeeting(id);
      addToast({ type: "success", title: "Meeting deleted" });
      navigate("/dashboard");
    } catch (err) {
      addToast({ type: "error", title: "Delete failed", message: extractApiError(err).message });
    }
  };

  if (loading || !meeting) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-4">
        <div className="h-32 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
        <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  const filteredTranscripts = (meeting.transcripts || []).filter((t) => {
    if (onlyHighlighted && !t.isHighlighted) return false;
    if (!transcriptSearch.trim()) return true;
    const q = transcriptSearch.toLowerCase();
    return t.text.toLowerCase().includes(q) || t.speakerName.toLowerCase().includes(q);
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/dashboard"
            className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-white">{meeting.title}</h1>
            <p className="text-xs text-slate-400">Meeting Notes & AI Intelligence</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/meetings/${id}/record`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:text-white"
          >
            <Radio className="h-3.5 w-3.5 text-cyan-400" />
            Record More
          </Link>
          <button
            type="button"
            onClick={handleGenerateAiNotes}
            disabled={summarizing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
          >
            {summarizing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {meeting.summary ? "Regenerate AI Notes" : "Generate AI Notes"}
          </button>
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      {/* Section 1: Overview & Share Controls */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Overview
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
            <div>
              <span className="text-slate-500 flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" /> Date
              </span>
              <p className="mt-1 font-medium text-slate-200">{formatDateTime(meeting.createdAt)}</p>
            </div>
            <div>
              <span className="text-slate-500 flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Duration
              </span>
              <p className="mt-1 font-medium text-slate-200">
                {formatDurationHuman(meeting.duration)}
              </p>
            </div>
            <div>
              <span className="text-slate-500 flex items-center gap-1">
                <Mic className="h-3.5 w-3.5" /> Source
              </span>
              <p className="mt-1 font-medium text-slate-200">
                {getAudioSourceLabel(meeting.audioSource)}
              </p>
            </div>
            <div>
              <span className="text-slate-500">Status</span>
              <p className="mt-1 font-medium capitalize text-emerald-400">
                {meeting.recordingStatus}
              </p>
            </div>
          </div>

          {audioBlobUrl && (
            <div className="border-t border-slate-800 pt-3">
              <p className="mb-2 text-xs font-medium text-slate-400">
                Session Audio Recording (Local Browser Buffer)
              </p>
              <audio controls src={audioBlobUrl} className="w-full h-9" />
            </div>
          )}
        </div>

        {/* Shareable Read-Only Link Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Share2 className="h-4 w-4 text-cyan-400" />
              Shareable Read-Only Notes
            </h2>
            {meeting.shareStatus?.isActive && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                Active Link
              </span>
            )}
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Generate a cryptographic read-only URL. Viewers cannot edit notes or see internal IDs.
          </p>

          {shareUrl ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-cyan-300"
                />
                <button
                  type="button"
                  onClick={handleCopyShareUrl}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy Link"}
                </button>
              </div>
              <div className="flex items-center justify-between text-xs">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                >
                  Open public view <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setRevokeConfirmOpen(true)}
                  className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Revoke Link
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleGenerateShare}
                disabled={sharing}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
              >
                {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
                {meeting.shareStatus?.isActive ? "Generate New Link" : "Create Shareable Link"}
              </button>
              {meeting.shareStatus?.isActive && (
                <button
                  type="button"
                  onClick={() => setRevokeConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Revoke Existing Link
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {aiError && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">AI Intelligence Unavailable</p>
            <p className="mt-1 text-xs text-amber-200/90">{aiError}</p>
          </div>
        </div>
      )}

      {/* Section 2: AI Summary */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            AI Summary
          </h2>
          {meeting.summary?.model && (
            <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[11px] text-slate-400">
              {meeting.summary.model}
            </span>
          )}
        </div>
        {meeting.summary ? (
          <p className="text-sm leading-relaxed text-slate-200">{meeting.summary.summary}</p>
        ) : (
          <p className="text-sm text-slate-400">
            No AI summary generated yet. Once your transcript has spoken segments and{" "}
            <code className="rounded bg-slate-950 px-1.5 py-0.5">GEMINI_API_KEY</code> is set,
            click <strong>Generate AI Notes</strong> above.
          </p>
        )}
      </section>

      {/* Section 3 & 4: Key Discussion Points & Decisions */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <FileText className="h-4 w-4 text-indigo-400" />
            Key Discussion Points
          </h2>
          {meeting.summary?.keyPoints?.length > 0 ? (
            <ul className="space-y-2 text-sm text-slate-300">
              {meeting.summary.keyPoints.map((pt, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No key discussion points extracted yet.</p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            Decisions
          </h2>
          {meeting.summary?.decisions?.length > 0 ? (
            <ul className="space-y-2 text-sm text-slate-300">
              {meeting.summary.decisions.map((dec, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span>{dec}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No agreed decisions extracted yet.</p>
          )}
        </section>
      </div>

      {/* Section 5: Action Items */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <ListChecks className="h-4 w-4 text-amber-400" />
          Action Items
        </h2>
        {meeting.actionItems?.length > 0 ? (
          <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
            {meeting.actionItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-100">{item.task}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>Assignee: {item.assignee || "Unassigned"}</span>
                    <span>•</span>
                    <span>Deadline: {item.deadline || "Not specified"}</span>
                  </div>
                </div>
                <select
                  value={item.status}
                  onChange={(e) => handleActionStatusChange(item.id, e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
                  aria-label={`Status for ${item.task}`}
                >
                  <option value="pending">Pending</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No action items extracted yet.</p>
        )}
      </section>

      {/* Section 6: Speaker Information & Management */}
      <SpeakerManagementPanel
        meetingId={id}
        speakers={meeting.speakers || []}
        onSpeakersChanged={loadMeeting}
      />

      {/* Section 7: Complete Transcript */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <MessageSquareText className="h-4 w-4 text-cyan-400" />
            Complete Transcript ({meeting.transcripts?.length || 0})
          </h2>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setOnlyHighlighted((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                onlyHighlighted
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-slate-700 bg-slate-950 text-slate-300"
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              Highlighted
            </button>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                value={transcriptSearch}
                onChange={(e) => setTranscriptSearch(e.target.value)}
                placeholder="Search transcript..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {filteredTranscripts.length === 0 ? (
          <p className="text-xs text-slate-500">No transcript segments match.</p>
        ) : (
          <div className="space-y-3">
            {filteredTranscripts.map((seg) => (
              <TranscriptSegmentCard
                key={seg.id}
                segment={seg}
                speakers={meeting.speakers || []}
                onRenameSpeaker={async (speakerId, displayName) => {
                  try {
                    await renameSpeaker(id, speakerId, displayName);
                    await loadMeeting();
                    addToast({
                      type: "success",
                      title: "Speaker renamed",
                      message: `Updated to "${displayName}".`,
                    });
                  } catch (err) {
                    addToast({
                      type: "error",
                      title: "Rename failed",
                      message: extractApiError(err).message,
                    });
                  }
                }}
                onReassignSpeaker={async (segmentId, targetSpeakerId) => {
                  try {
                    await reassignSegmentSpeaker(id, segmentId, targetSpeakerId);
                    await loadMeeting();
                    addToast({ type: "success", title: "Segment speaker updated" });
                  } catch (err) {
                    addToast({
                      type: "error",
                      title: "Reassign failed",
                      message: extractApiError(err).message,
                    });
                  }
                }}
                onToggleHighlight={handleToggleHighlight}
              />
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={revokeConfirmOpen}
        title="Revoke Sharing Link"
        message="Anyone currently holding the existing share URL will immediately lose access to these meeting notes. Continue?"
        confirmLabel="Revoke Link"
        destructive
        onCancel={() => setRevokeConfirmOpen(false)}
        onConfirm={handleRevokeShare}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Delete Meeting"
        message={`Permanently delete "${meeting.title}" and all associated transcripts, notes, and share links?`}
        confirmLabel="Delete Meeting"
        destructive
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteMeeting}
      />
    </div>
  );
}
