import React, { useEffect, useState } from "react";
import {
  Check,
  Eye,
  GitMerge,
  HelpCircle,
  Info,
  Mic,
  Plus,
  Radio,
  ShieldCheck,
  UserCheck,
  Users,
  Volume2,
} from "lucide-react";
import {
  createSpeaker,
  extractApiError,
  getPlatformCapabilities,
  mergeSpeakers,
  renameSpeaker,
} from "../services/api";
import { useToast } from "../context/ToastContext";

export function IdentificationBadge({ method, confidence }) {
  const confLabel =
    typeof confidence === "number" ? ` · ${Math.round(confidence * 100)}%` : "";

  switch (method) {
    case "platform_identity":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          Verified Identity{confLabel}
        </span>
      );
    case "visual_ocr":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/35 bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
          <Eye className="h-3 w-3" />
          Visual OCR{confLabel}
        </span>
      );
    case "manual_mapping":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
          <UserCheck className="h-3 w-3" />
          Mapped{confLabel}
        </span>
      );
    case "unknown":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300">
          <HelpCircle className="h-3 w-3" />
          Unidentified
        </span>
      );
    case "diarization":
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
          <Radio className="h-3 w-3" />
          Voice Diarized{confLabel}
        </span>
      );
  }
}

export function SpeakerManagementPanel({
  meetingId,
  speakers = [],
  activeSpeakerId = null,
  activeSpeakerLabel = null,
  isLive = false,
  onSelectActiveHint = null,
  onSpeakersChanged,
}) {
  const { addToast } = useToast();
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);

  const [newParticipantName, setNewParticipantName] = useState("");
  const [adding, setAdding] = useState(false);

  const [mergeSource, setMergeSource] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  const [merging, setMerging] = useState(false);

  const [showPlatformGuide, setShowPlatformGuide] = useState(false);
  const [platforms, setPlatforms] = useState([]);

  useEffect(() => {
    const next = {};
    for (const sp of speakers) {
      next[sp.id] = sp.displayName;
    }
    setDrafts(next);
  }, [speakers]);

  useEffect(() => {
    if (showPlatformGuide && platforms.length === 0) {
      getPlatformCapabilities()
        .then(setPlatforms)
        .catch(() => {});
    }
  }, [showPlatformGuide, platforms.length]);

  const handleSaveName = async (speakerId) => {
    const name = drafts[speakerId]?.trim();
    if (!name) return;
    setSavingId(speakerId);
    try {
      await renameSpeaker(meetingId, speakerId, name);
      addToast({ type: "success", title: "Speaker mapped", message: `Assigned name "${name}".` });
      await onSpeakersChanged?.();
    } catch (err) {
      addToast({ type: "error", title: "Rename failed", message: extractApiError(err).message });
    } finally {
      setSavingId(null);
    }
  };

  const handleAddParticipant = async (e) => {
    e.preventDefault();
    const name = newParticipantName.trim();
    if (!name || adding) return;
    setAdding(true);
    try {
      await createSpeaker(meetingId, {
        displayName: name,
        identificationMethod: /^unknown/i.test(name) ? "unknown" : "manual_mapping",
      });
      setNewParticipantName("");
      addToast({ type: "success", title: "Participant added", message: `"${name}" added to roster.` });
      await onSpeakersChanged?.();
    } catch (err) {
      addToast({ type: "error", title: "Add failed", message: extractApiError(err).message });
    } finally {
      setAdding(false);
    }
  };

  const handleMerge = async (e) => {
    e.preventDefault();
    if (!mergeSource || !mergeTarget || mergeSource === mergeTarget || merging) return;
    setMerging(true);
    try {
      const res = await mergeSpeakers(meetingId, mergeSource, mergeTarget);
      setMergeSource("");
      setMergeTarget("");
      addToast({
        type: "success",
        title: "Speakers merged",
        message: `Moved ${res.movedSegmentsCount} segments into "${res.mergedInto.displayName}".`,
      });
      await onSpeakersChanged?.();
    } catch (err) {
      addToast({ type: "error", title: "Merge failed", message: extractApiError(err).message });
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">
            Speaker Identification & Management ({speakers.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setShowPlatformGuide((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
        >
          <Info className="h-3.5 w-3.5 text-cyan-400" />
          {showPlatformGuide ? "Hide Platform Capabilities" : "Zoom / Meet / Teams Support"}
        </button>
      </div>

      {/* Honest Audio Identity Accuracy Banner */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-300 leading-relaxed">
        <span className="font-semibold text-cyan-300">Identity Accuracy Policy:</span> Browser tab
        & microphone capture provides a mixed audio stream without participant names. Voice
        diarization separates voices as <code className="text-slate-200">Speaker 1</code>,{" "}
        <code className="text-slate-200">Speaker 2</code>, or{" "}
        <code className="text-slate-200">Unknown Speaker</code> until mapped manually or attributed
        by a verified platform stream (Zoom RTMS / Teams Media Bot).
      </div>

      {showPlatformGuide && (
        <div className="grid gap-3 sm:grid-cols-2">
          {platforms.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">{p.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    p.supportsVerifiedIdentity
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-slate-800 text-slate-300"
                  }`}
                >
                  {p.supportsVerifiedIdentity ? "Verified Identity" : "Diarization + Mapping"}
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed">{p.notes}</p>
            </div>
          ))}
        </div>
      )}

      {/* Speaker / Participant Cards */}
      {speakers.length === 0 ? (
        <p className="text-xs text-slate-500">
          No speakers detected yet. Add participants below or start recording to detect voices.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {speakers.map((sp) => {
            const isSpeakingNow =
              (activeSpeakerId && activeSpeakerId === sp.id) ||
              (activeSpeakerLabel && activeSpeakerLabel === sp.speakerLabel);

            return (
              <div
                key={sp.id}
                className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                  isSpeakingNow
                    ? "border-cyan-400/70 bg-cyan-500/5"
                    : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: sp.colorHex || "#22d3ee" }}
                    />
                    <span className="font-mono text-slate-400">{sp.speakerLabel}</span>
                    {isSpeakingNow && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                        <Volume2 className="h-3 w-3 animate-pulse" />
                        Speaking
                      </span>
                    )}
                  </div>
                  <IdentificationBadge method={sp.identificationMethod} />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={drafts[sp.id] ?? sp.displayName}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [sp.id]: e.target.value }))
                    }
                    onKeyDown={(e) => e.key === "Enter" && handleSaveName(sp.id)}
                    placeholder="Edit speaker name (e.g. Speaker Beta)..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingId === sp.id}
                    onClick={() => handleSaveName(sp.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-cyan-600 hover:text-white transition-colors"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save Name
                  </button>
                  {isLive && onSelectActiveHint && (
                    <button
                      type="button"
                      onClick={() => onSelectActiveHint(sp.speakerLabel)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 text-[11px] text-slate-300 hover:border-cyan-500 hover:text-cyan-300"
                      title="Attribute next utterance to this speaker"
                    >
                      <Mic className="h-3 w-3" />
                      Active
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Participant + Merge Speakers Controls */}
      <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-2">
        <form onSubmit={handleAddParticipant} className="space-y-2">
          <label className="block text-xs font-medium text-slate-400">
            Add Participant / Unknown Speaker
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={newParticipantName}
              onChange={(e) => setNewParticipantName(e.target.value)}
              placeholder="e.g. Speaker Alpha"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={adding || !newParticipantName.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        </form>

        {speakers.length >= 2 && (
          <form onSubmit={handleMerge} className="space-y-2">
            <label className="block text-xs font-medium text-slate-400">
              Merge Duplicate Speakers
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                value={mergeSource}
                onChange={(e) => setMergeSource(e.target.value)}
                className="flex-1 min-w-[110px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                aria-label="Source speaker to merge"
              >
                <option value="">From speaker...</option>
                {speakers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName} ({s.speakerLabel})
                  </option>
                ))}
              </select>
              <select
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
                className="flex-1 min-w-[110px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                aria-label="Target speaker to merge into"
              >
                <option value="">Into speaker...</option>
                {speakers
                  .filter((s) => s.id !== mergeSource)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} ({s.speakerLabel})
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                disabled={merging || !mergeSource || !mergeTarget || mergeSource === mergeTarget}
                className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                <GitMerge className="h-3.5 w-3.5" />
                Merge
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
