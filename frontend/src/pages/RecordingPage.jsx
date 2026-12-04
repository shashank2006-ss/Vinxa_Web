import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Edit3,
  FileText,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Radio,
  Square,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  extractApiError,
  getMeeting,
  reassignSegmentSpeaker,
  renameSpeaker,
  startRecordingApi,
  stopRecordingApi,
  summarizeMeeting,
  toggleHighlight,
  updateMeeting,
} from "../services/api";
import { VinxaAudioEngine } from "../services/audioEngine";
import { VisualSpeakerSyncEngine } from "../services/vision/speakerSyncEngine";
import { AudioWaveform } from "../components/AudioWaveform";
import { VisualSpeakerPanel } from "../components/VisualSpeakerPanel";
import { TranscriptSegmentCard } from "../components/TranscriptSegmentCard";
import {
  IdentificationBadge,
  SpeakerManagementPanel,
} from "../components/SpeakerManagementPanel";
import { useToast } from "../context/ToastContext";
import { formatTimestamp, SUPPORTED_LANGUAGES } from "../utils/format";

export function RecordingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { addToast } = useToast();

  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  // Recording controls & status
  const [audioSource, setAudioSource] = useState("microphone");
  const [language, setLanguage] = useState("en-US");
  const [recState, setRecState] = useState("idle"); // idle | starting | recording | paused | finalizing
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micStatus, setMicStatus] = useState("unknown"); // unknown | granted | denied
  const [tabStatus, setTabStatus] = useState("idle"); // idle | sharing | no_audio | cancelled | ended | error
  const [wsStatus, setWsStatus] = useState("disconnected"); // disconnected | connected | reconnecting
  const [sttProvider, setSttProvider] = useState("not started");
  const [sttLatencyMs, setSttLatencyMs] = useState(null);
  const [wsRttMs, setWsRttMs] = useState(null);
  const [frequencyData, setFrequencyData] = useState(null);
  const [streamError, setStreamError] = useState(null);

  // Live transcript & speaker tracking
  const [segments, setSegments] = useState([]);
  const [speakers, setSpeakers] = useState([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState(null);
  const [activeSpeakerLabel, setActiveSpeakerLabel] = useState(null);
  const [partialSegment, setPartialSegment] = useState(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Visual speaker identification (CV + OCR)
  const [visualEnabled, setVisualEnabled] = useState(true);
  const [platformMode, setPlatformMode] = useState("auto");
  const [visionFps, setVisionFps] = useState(2);
  const [tabVideoStream, setTabVideoStream] = useState(null);
  const [visualState, setVisualState] = useState(null);

  const engineRef = useRef(null);
  const visionRef = useRef(null);
  const timerRef = useRef(null);
  const transcriptEndRef = useRef(null);
  const autoStartTriggeredRef = useRef(false);

  const loadMeeting = useCallback(async () => {
    setLoading(true);
    try {
      const m = await getMeeting(id);
      setMeeting(m);
      setTitleDraft(m.title);
      setAudioSource(m.audioSource || "microphone");
      setLanguage(m.language || "en-US");
      setSegments(m.transcripts || []);
      setSpeakers(m.speakers || []);
      setElapsedSec(m.duration || 0);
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
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      visionRef.current?.stop();
      engineRef.current?.cleanup();
    };
  }, [loadMeeting]);

  useEffect(() => {
    if (autoScroll) {
      transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [segments, partialSegment, autoScroll]);

  const handleStopRecording = useCallback(async () => {
    if (!engineRef.current || recState === "idle" || recState === "finalizing") return;
    setRecState("finalizing");
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    let durationSec = elapsedSec;
    let audioBlobUrl = null;
    try {
      visionRef.current?.stop();
      visionRef.current = null;
      setTabVideoStream(null);
      const res = await engineRef.current.stop();
      durationSec = res.durationSec || elapsedSec;
      audioBlobUrl = res.audioBlobUrl;
      await stopRecordingApi(id, { duration: durationSec });
    } catch (err) {
      addToast({
        type: "error",
        title: "Stop recording error",
        message: extractApiError(err).message,
      });
    }

    setPartialSegment(null);
    setRecState("idle");

    // Attempt AI summarization immediately if transcript exists
    let aiNotice = null;
    try {
      await summarizeMeeting(id);
      addToast({
        type: "success",
        title: "Meeting Notes Generated",
        message: "Summary, decisions, and action items are ready.",
      });
    } catch (err) {
      const apiErr = extractApiError(err);
      aiNotice = apiErr.message;
      if (apiErr.code === "AI_NOT_CONFIGURED") {
        addToast({
          type: "info",
          title: "Recording Saved (AI Key Needed)",
          message: apiErr.message,
        });
      }
    }

    navigate(`/meetings/${id}/notes`, {
      state: { audioBlobUrl, aiNotice },
    });
  }, [id, recState, elapsedSec, addToast, navigate]);

  const handleStartRecording = useCallback(async () => {
    if (recState !== "idle") return;
    setStreamError(null);
    setRecState("starting");

    const engine = new VinxaAudioEngine({
      onMicStatus: setMicStatus,
      onTabStatus: setTabStatus,
      onTabVideoStream: (vStream) => {
        setTabVideoStream(vStream);
        const vision = new VisualSpeakerSyncEngine({
          onStateChange: (state) => {
            setVisualState(state);
            const active = state.active;
            if (active && engineRef.current) {
              engineRef.current.sendVisualObservation({
                timestampSec: engineRef.current.getElapsedSeconds(),
                speakerName: active.speakerName,
                confidence: active.confidence,
                simultaneous: Boolean(active.simultaneousSpeakers),
                reason: active.reason,
              });
            }
          },
        });
        vision.setEnabled(visualEnabled);
        vision.start({
          videoStream: vStream,
          fps: visionFps,
          platformMode,
          getElapsedSeconds: () => engineRef.current?.getElapsedSeconds() || 0,
        });
        visionRef.current = vision;
      },
      onConnectionStatus: (s) => {
        setWsStatus(s.status || "connected");
        if (s.provider) setSttProvider(s.provider);
      },
      onRecordingStarted: (info) => {
        if (info.provider) setSttProvider(info.provider);
      },
      onWaveform: (freq) => setFrequencyData(freq),
      onRtt: setWsRttMs,
      onPartial: (partial) => {
        setPartialSegment(partial);
        setActiveSpeakerId(partial.speakerId || null);
        setActiveSpeakerLabel(partial.speakerLabel || null);
        if (typeof partial.latencyMs === "number") setSttLatencyMs(partial.latencyMs);
      },
      onSpeakerDetected: (sp) => {
        if (!sp) return;
        setSpeakers((prev) => (prev.some((s) => s.id === sp.id) ? prev : [...prev, sp]));
      },
      onSpeakerUpdated: (sp) => {
        if (!sp) return;
        setSpeakers((prev) => prev.map((s) => (s.id === sp.id ? sp : s)));
        setSegments((prev) =>
          prev.map((seg) =>
            seg.speakerId === sp.id
              ? {
                  ...seg,
                  speakerName: sp.displayName,
                  identificationMethod: sp.identificationMethod,
                }
              : seg
          )
        );
      },
      onSpeakersMerged: () => {
        getMeeting(id).then((m) => {
          setSpeakers(m.speakers || []);
          setSegments(m.transcripts || []);
        });
      },
      onSegmentReassigned: (seg) => {
        if (!seg) return;
        setSegments((prev) => prev.map((s) => (s.id === seg.id ? seg : s)));
      },
      onFinal: (finalSeg) => {
        setPartialSegment((prev) =>
          prev && prev.segmentId === finalSeg.replacesPartialId ? null : prev
        );
        setActiveSpeakerId(finalSeg.speakerId || null);
        setActiveSpeakerLabel(finalSeg.speakerLabel || null);
        if (typeof finalSeg.latencyMs === "number") setSttLatencyMs(finalSeg.latencyMs);
        if (finalSeg.speakerId) {
          setSpeakers((prev) =>
            prev.some((s) => s.id === finalSeg.speakerId)
              ? prev
              : [
                  ...prev,
                  {
                    id: finalSeg.speakerId,
                    speakerLabel: finalSeg.speakerLabel,
                    displayName: finalSeg.speakerName,
                    colorHex: finalSeg.colorHex,
                    identificationMethod: finalSeg.identificationMethod,
                  },
                ]
          );
        }
        setSegments((prev) => {
          if (prev.some((s) => s.id === finalSeg.segmentId)) return prev;
          return [
            ...prev,
            {
              id: finalSeg.segmentId,
              speakerId: finalSeg.speakerId,
              speakerLabel: finalSeg.speakerLabel,
              speakerName: finalSeg.speakerName,
              colorHex: finalSeg.colorHex,
              text: finalSeg.text,
              startTime: finalSeg.startTime,
              endTime: finalSeg.endTime,
              identificationMethod: finalSeg.identificationMethod,
              confidence: finalSeg.confidence,
              isFinal: true,
              isHighlighted: Boolean(finalSeg.isHighlighted),
            },
          ];
        });
      },
      onTranscriptionError: (err) => {
        setStreamError(err.message);
        addToast({
          type: "error",
          title: err.code === "STT_NOT_CONFIGURED" ? "STT Credentials Required" : "Transcription Error",
          message: err.message,
        });
      },
      onError: (msg) => {
        setStreamError(msg);
      },
      onRemoteShareEnded: () => {
        addToast({
          type: "info",
          title: "Browser Tab Sharing Stopped",
          message: "Finalizing your recording and saving transcript...",
        });
        handleStopRecording();
      },
    });

    engineRef.current = engine;

    try {
      await startRecordingApi(id, { audioSource, language });
      await engine.start({ meetingId: id, audioSource, language });
      setRecState("recording");

      timerRef.current = setInterval(() => {
        if (engineRef.current) {
          setElapsedSec(Math.floor(engineRef.current.getElapsedSeconds()));
        }
      }, 250);
    } catch (err) {
      setRecState("idle");
      const msg = err?.message || "Failed to start audio capture.";
      setStreamError(msg);
      addToast({ type: "error", title: "Recording Failed", message: msg });
    }
  }, [id, audioSource, language, recState, addToast, handleStopRecording]);

  useEffect(() => {
    if (!loading && meeting && location.state?.autoStart && !autoStartTriggeredRef.current) {
      autoStartTriggeredRef.current = true;
      handleStartRecording();
    }
  }, [loading, meeting, location.state, handleStartRecording]);

  const handlePause = () => {
    if (recState !== "recording") return;
    engineRef.current?.pause();
    visionRef.current?.setEnabled(false);
    setRecState("paused");
  };

  const handleResume = () => {
    if (recState !== "paused") return;
    engineRef.current?.resume();
    visionRef.current?.setEnabled(visualEnabled);
    setRecState("recording");
  };

  const handleSaveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === meeting?.title) {
      setEditingTitle(false);
      return;
    }
    try {
      const updated = await updateMeeting(id, { title: trimmed });
      setMeeting((prev) => ({ ...prev, title: updated.title }));
      setEditingTitle(false);
      addToast({ type: "success", title: "Title updated" });
    } catch (err) {
      addToast({ type: "error", title: "Update failed", message: extractApiError(err).message });
    }
  };

  const handleToggleHighlight = async (segmentId) => {
    try {
      const res = await toggleHighlight(id, segmentId);
      setSegments((prev) =>
        prev.map((s) => (s.id === segmentId ? { ...s, isHighlighted: res.isHighlighted } : s))
      );
    } catch (err) {
      addToast({ type: "error", title: "Highlight failed", message: extractApiError(err).message });
    }
  };

  const handleReassignSegment = async (segmentId, targetSpeakerId) => {
    try {
      const updated = await reassignSegmentSpeaker(id, segmentId, targetSpeakerId);
      setSegments((prev) => prev.map((s) => (s.id === segmentId ? updated : s)));
      addToast({
        type: "success",
        title: "Segment reassigned",
        message: `Attributed to ${updated.speakerName}.`,
      });
    } catch (err) {
      addToast({ type: "error", title: "Reassign failed", message: extractApiError(err).message });
    }
  };

  const refreshSpeakersAndTranscript = async () => {
    const m = await getMeeting(id);
    setSpeakers(m.speakers || []);
    setSegments(m.transcripts || []);
  };

  const handleRenameSpeakerInline = async (speakerId, displayName) => {
    try {
      await renameSpeaker(id, speakerId, displayName);
      await refreshSpeakersAndTranscript();
      addToast({ type: "success", title: "Speaker renamed", message: `Updated to "${displayName}".` });
    } catch (err) {
      addToast({ type: "error", title: "Rename failed", message: extractApiError(err).message });
    }
  };

  if (loading || !meeting) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="h-40 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  const isActive = recState === "recording" || recState === "paused";

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/dashboard"
            className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          {editingTitle ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSaveTitle()}
                className="rounded-xl border border-cyan-500/50 bg-slate-950 px-3 py-1.5 text-lg font-bold text-white focus:outline-none"
                autoFocus
              />
              <button
                type="button"
                onClick={handleSaveTitle}
                className="rounded-xl bg-cyan-600 p-2 text-white hover:bg-cyan-500"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="truncate text-xl font-bold text-white sm:text-2xl">{meeting.title}</h1>
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Edit meeting title"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to={`/meetings/${id}/transcript`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5 text-cyan-400" />
            Live Transcript View
          </Link>
          <Link
            to={`/meetings/${id}/notes`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white"
          >
            <FileText className="h-3.5 w-3.5 text-emerald-400" />
            Meeting Notes
          </Link>
        </div>
      </div>

      {/* Main Grid: Controls (left) + Live Transcript (right) */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recording Controls Panel */}
        <section className="lg:col-span-5 space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          {/* Status + Timer */}
          <div className="flex items-center justify-between border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-3 w-3 rounded-full ${
                  recState === "recording"
                    ? "bg-rose-500 animate-pulse"
                    : recState === "paused"
                      ? "bg-amber-400"
                      : "bg-slate-600"
                }`}
              />
              <span className="text-sm font-semibold capitalize text-white">
                {recState === "idle" ? "Ready to Record" : recState}
              </span>
            </div>
            <div className="font-mono text-2xl font-bold tracking-wider text-cyan-400">
              {formatTimestamp(elapsedSec)}
            </div>
          </div>

          {/* Audio Source & Language */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Audio Source
              </label>
              <select
                value={audioSource}
                onChange={(e) => setAudioSource(e.target.value)}
                disabled={isActive || recState === "starting"}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 disabled:opacity-50 focus:border-cyan-500 focus:outline-none"
              >
                <option value="microphone">Microphone</option>
                <option value="browser_tab">Browser Tab Audio</option>
                <option value="both">Mic + Browser Tab</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={isActive || recState === "starting"}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 disabled:opacity-50 focus:border-cyan-500 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Waveform */}
          <AudioWaveform
            frequencyData={frequencyData}
            isRecording={recState === "recording"}
            isPaused={recState === "paused"}
          />

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2.5">
            {recState === "idle" || recState === "starting" ? (
              <button
                type="button"
                onClick={handleStartRecording}
                disabled={recState === "starting"}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors"
              >
                {recState === "starting" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Radio className="h-4 w-4" />
                )}
                {recState === "starting" ? "Connecting..." : "Start Recording"}
              </button>
            ) : (
              <>
                {recState === "recording" ? (
                  <button
                    type="button"
                    onClick={handlePause}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-sm font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Pause className="h-4 w-4" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleResume}
                    disabled={recState === "finalizing"}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <Play className="h-4 w-4" />
                    Resume
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleStopRecording}
                  disabled={recState === "finalizing"}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-60"
                >
                  {recState === "finalizing" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Square className="h-4 w-4 fill-current" />
                  )}
                  {recState === "finalizing" ? "Generating Notes..." : "Stop Recording"}
                </button>
              </>
            )}
          </div>

          {/* Hardware & Stream Telemetry */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400">
                {micStatus === "denied" ? (
                  <MicOff className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-cyan-400" />
                )}
                <span>Microphone</span>
              </div>
              <p className="mt-1 font-semibold capitalize text-slate-200">{micStatus}</p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400">
                <Monitor className="h-3.5 w-3.5 text-indigo-400" />
                <span>Browser Tab</span>
              </div>
              <p className="mt-1 font-semibold capitalize text-slate-200">
                {tabStatus.replace("_", " ")}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400">
                {wsStatus === "connected" ? (
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-slate-500" />
                )}
                <span>WebSocket</span>
              </div>
              <p className="mt-1 font-semibold capitalize text-slate-200">{wsStatus}</p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-slate-400">STT & Latency</div>
              <p className="mt-1 font-semibold text-slate-200 truncate">
                {sttLatencyMs !== null
                  ? `${sttLatencyMs}ms (${sttProvider})`
                  : wsRttMs !== null
                    ? `RTT ${wsRttMs}ms`
                    : sttProvider}
              </p>
            </div>
          </div>

          {streamError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <p className="leading-relaxed">{streamError}</p>
            </div>
          )}
        </section>

        {/* Live Transcript Feed */}
        <section className="lg:col-span-7 flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-5 h-[560px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3.5">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold text-white">Live Transcript</h2>
              {recState === "recording" && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-medium text-rose-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-ping" />
                  LIVE
                </span>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-cyan-500 focus:ring-0"
              />
              Auto-scroll
            </label>
          </div>

          <div className="mt-4 flex-1 overflow-y-auto space-y-3 pr-1">
            {segments.length === 0 && !partialSegment ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-6">
                <Mic className="h-8 w-8 text-slate-600" />
                <p className="mt-3 text-sm font-medium text-slate-300">
                  Waiting for speech...
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Start recording with your microphone or shared browser tab. Speaker-diarized
                  segments and timestamps will stream here in real time.
                </p>
              </div>
            ) : (
              <>
                {segments.map((seg) => (
                  <TranscriptSegmentCard
                    key={seg.id}
                    segment={seg}
                    speakers={speakers}
                    onRenameSpeaker={handleRenameSpeakerInline}
                    onReassignSpeaker={handleReassignSegment}
                    onToggleHighlight={handleToggleHighlight}
                  />
                ))}

                {partialSegment && (
                  <div className="rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/5 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-cyan-300">
                        {partialSegment.speakerName || partialSegment.speakerLabel} –{" "}
                        <span className="font-mono text-slate-400">
                          {formatTimestamp(partialSegment.startTime)}
                        </span>{" "}
                        <span className="text-[11px] font-normal text-cyan-400/80">(Speaking...)</span>
                      </span>
                      <IdentificationBadge method={partialSegment.identificationMethod} />
                    </div>
                    <p className="mt-1.5 text-sm italic text-slate-300">
                      &ldquo;{partialSegment.text}&rdquo;
                    </p>
                  </div>
                )}
              </>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>
      </div>

      {/* Automatic Visual Speaker Identification (Zoom / Meet / Teams) */}
      {(audioSource === "browser_tab" || audioSource === "both" || tabVideoStream) && (
        <VisualSpeakerPanel
          enabled={visualEnabled}
          onToggleEnabled={(next) => {
            setVisualEnabled(next);
            visionRef.current?.setEnabled(next);
          }}
          platformMode={platformMode}
          onPlatformModeChange={(mode) => {
            setPlatformMode(mode);
            visionRef.current?.setPlatformMode(mode);
          }}
          fps={visionFps}
          onFpsChange={(nextFps) => {
            setVisionFps(nextFps);
            visionRef.current?.setFps(nextFps);
          }}
          isTabActive={Boolean(tabVideoStream)}
          videoStream={tabVideoStream}
          visualState={visualState}
        />
      )}

      {/* Live Speaker Management Panel */}
      <SpeakerManagementPanel
        meetingId={id}
        speakers={speakers}
        activeSpeakerId={activeSpeakerId}
        activeSpeakerLabel={activeSpeakerLabel}
        isLive={recState === "recording"}
        onSelectActiveHint={(label) => {
          engineRef.current?.setSpeakerHint(label);
          setActiveSpeakerLabel(label);
          addToast({
            type: "info",
            title: "Active speaker hint updated",
            message: `Next speech attributed to ${label}.`,
          });
        }}
        onSpeakersChanged={refreshSpeakersAndTranscript}
      />
    </div>
  );
}
