import React, { useState } from "react";
import { Check, Edit3, Star, X } from "lucide-react";
import { formatTimestamp } from "../utils/format";
import { IdentificationBadge } from "./SpeakerManagementPanel";

export function TranscriptSegmentCard({
  segment,
  speakers = [],
  onRenameSpeaker,
  onReassignSpeaker,
  onToggleHighlight,
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(segment.speakerName || segment.speakerLabel || "");
  const [saving, setSaving] = useState(false);

  const handleSaveRename = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || !segment.speakerId || !onRenameSpeaker) {
      setEditingName(false);
      return;
    }
    setSaving(true);
    try {
      await onRenameSpeaker(segment.speakerId, trimmed);
      setEditingName(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`rounded-xl border p-3.5 transition-colors ${
        segment.isHighlighted
          ? "border-amber-500/40 bg-amber-500/5"
          : "border-slate-800/90 bg-slate-950/60"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {editingName ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveRename();
                  if (e.key === "Escape") setEditingName(false);
                }}
                placeholder="Enter speaker name..."
                className="w-36 rounded-md border border-cyan-500/60 bg-slate-900 px-2 py-0.5 text-xs text-white focus:outline-none"
                autoFocus
              />
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveRename}
                className="rounded-md bg-cyan-600 p-1 text-white hover:bg-cyan-500"
                title="Save speaker name"
              >
                <Check className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setEditingName(false)}
                className="rounded-md bg-slate-800 p-1 text-slate-300 hover:text-white"
                title="Cancel"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="font-semibold" style={{ color: segment.colorHex || "#22d3ee" }}>
                {segment.speakerName || segment.speakerLabel} –{" "}
                <span className="font-mono text-slate-400">
                  {formatTimestamp(segment.startTime)}
                </span>
              </span>
              {segment.speakerId && onRenameSpeaker && (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(segment.speakerName || segment.speakerLabel || "");
                    setEditingName(true);
                  }}
                  className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-cyan-300"
                  title="Edit speaker name"
                  aria-label="Edit speaker name"
                >
                  <Edit3 className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <IdentificationBadge
            method={segment.identificationMethod}
            confidence={segment.confidence}
          />
        </div>

        <div className="flex items-center gap-2">
          {speakers.length > 0 && onReassignSpeaker && (
            <select
              value={segment.speakerId || ""}
              onChange={(e) => onReassignSpeaker(segment.id, e.target.value)}
              className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 focus:border-cyan-500 focus:outline-none"
              aria-label="Reassign segment speaker"
            >
              {speakers.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.displayName}
                </option>
              ))}
            </select>
          )}
          {onToggleHighlight && (
            <button
              type="button"
              onClick={() => onToggleHighlight(segment.id)}
              className={`rounded-md p-1 transition-colors ${
                segment.isHighlighted
                  ? "text-amber-400 bg-amber-500/15"
                  : "text-slate-500 hover:text-amber-300"
              }`}
              title="Toggle highlight"
            >
              <Star className={`h-3.5 w-3.5 ${segment.isHighlighted ? "fill-current" : ""}`} />
            </button>
          )}
        </div>
      </div>

      <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
        &ldquo;{segment.text}&rdquo;
      </p>
    </div>
  );
}
