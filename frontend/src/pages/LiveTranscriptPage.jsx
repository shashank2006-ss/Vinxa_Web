import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  FileText,
  Radio,
  Users,
  Wifi,
} from "lucide-react";
import {
  extractApiError,
  getMeeting,
  reassignSegmentSpeaker,
  renameSpeaker,
  toggleHighlight,
} from "../services/api";
import { useToast } from "../context/ToastContext";
import { TranscriptSegmentCard } from "../components/TranscriptSegmentCard";
import { SpeakerManagementPanel } from "../components/SpeakerManagementPanel";

export function LiveTranscriptPage() {
  const { id } = useParams();
  const { addToast } = useToast();

  const [meeting, setMeeting] = useState(null);
  const [segments, setSegments] = useState([]);
  const [speakers, setSpeakers] = useState([]);
  const [selectedSpeaker, setSelectedSpeaker] = useState("ALL");
  const [autoScroll, setAutoScroll] = useState(true);
  const [loading, setLoading] = useState(true);

  const endRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      const m = await getMeeting(id);
      setMeeting(m);
      setSegments(m.transcripts || []);
      setSpeakers(m.speakers || []);
    } catch (err) {
      addToast({ type: "error", title: "Failed to load transcript", message: extractApiError(err).message });
    } finally {
      setLoading(false);
    }
  }, [id, addToast]);

  useEffect(() => {
    fetchData();
    const poll = setInterval(fetchData, 2000);
    return () => clearInterval(poll);
  }, [fetchData]);

  useEffect(() => {
    if (autoScroll) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [segments.length, autoScroll]);

  const handleHighlight = async (segmentId) => {
    try {
      const res = await toggleHighlight(id, segmentId);
      setSegments((prev) =>
        prev.map((s) => (s.id === segmentId ? { ...s, isHighlighted: res.isHighlighted } : s))
      );
    } catch (err) {
      addToast({ type: "error", title: "Error", message: extractApiError(err).message });
    }
  };

  const handleReassignSegment = async (segmentId, targetSpeakerId) => {
    try {
      const updated = await reassignSegmentSpeaker(id, segmentId, targetSpeakerId);
      setSegments((prev) => prev.map((s) => (s.id === segmentId ? updated : s)));
      addToast({
        type: "success",
        title: "Speaker updated",
        message: `Assigned segment to ${updated.speakerName}.`,
      });
    } catch (err) {
      addToast({ type: "error", title: "Reassign failed", message: extractApiError(err).message });
    }
  };

  const handleRenameSpeaker = async (speakerId, displayName) => {
    try {
      await renameSpeaker(id, speakerId, displayName);
      await fetchData();
      addToast({ type: "success", title: "Speaker renamed", message: `Updated to "${displayName}".` });
    } catch (err) {
      addToast({ type: "error", title: "Rename failed", message: extractApiError(err).message });
    }
  };

  const visibleSegments =
    selectedSpeaker === "ALL"
      ? segments
      : segments.filter((s) => s.speakerId === selectedSpeaker);

  if (loading && !meeting) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  const isLive = meeting?.recordingStatus === "recording";
  const latestSpeakerId = segments.length > 0 ? segments[segments.length - 1].speakerId : null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to={`/meetings/${id}/record`}
            className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
            aria-label="Back to Recording"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-white">{meeting?.title || "Live Transcript"}</h1>
            <div className="mt-1 flex items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Wifi className={`h-3.5 w-3.5 ${isLive ? "text-emerald-400" : "text-slate-500"}`} />
                {isLive ? "Streaming Live" : `Status: ${meeting?.recordingStatus}`}
              </span>
              <span>{segments.length} finalized segments</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to={`/meetings/${id}/record`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:text-white"
          >
            <Radio className="h-3.5 w-3.5 text-cyan-400" />
            Controls
          </Link>
          <Link
            to={`/meetings/${id}/notes`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <FileText className="h-3.5 w-3.5" />
            Meeting Notes
          </Link>
        </div>
      </div>

      {/* Filter & Auto-scroll bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs text-slate-400 mr-1">
            <Users className="h-3.5 w-3.5" />
            Speakers:
          </span>
          <button
            type="button"
            onClick={() => setSelectedSpeaker("ALL")}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
              selectedSpeaker === "ALL"
                ? "bg-cyan-500 text-slate-950"
                : "bg-slate-800 text-slate-300 hover:text-white"
            }`}
          >
            All
          </button>
          {speakers.map((sp) => (
            <button
              key={sp.id}
              type="button"
              onClick={() => setSelectedSpeaker(sp.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium border ${
                selectedSpeaker === sp.id
                  ? "border-cyan-400 bg-slate-800 text-white"
                  : "border-slate-700 bg-slate-950 text-slate-300 hover:text-white"
              }`}
              style={{ borderLeftColor: sp.colorHex, borderLeftWidth: 3 }}
            >
              {sp.displayName}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950 text-cyan-500"
          />
          Auto-scroll
        </label>
      </div>

      {/* Transcript Container */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 min-h-[420px] max-h-[58vh] overflow-y-auto space-y-3">
        {visibleSegments.length === 0 ? (
          <div className="py-20 text-center text-sm text-slate-400">
            No transcript segments recorded yet.
          </div>
        ) : (
          visibleSegments.map((seg) => (
            <TranscriptSegmentCard
              key={seg.id}
              segment={seg}
              speakers={speakers}
              onRenameSpeaker={handleRenameSpeaker}
              onReassignSpeaker={handleReassignSegment}
              onToggleHighlight={handleHighlight}
            />
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Speaker Management Panel */}
      <SpeakerManagementPanel
        meetingId={id}
        speakers={speakers}
        activeSpeakerId={isLive ? latestSpeakerId : null}
        isLive={isLive}
        onSpeakersChanged={fetchData}
      />
    </div>
  );
}
