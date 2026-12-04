import { ParticipantOcrService } from "./ocrService";

const ANALYSIS_WIDTH = 480;
const ANALYSIS_HEIGHT = 270;
const OCR_REFRESH_MS = 4000;
const TIMELINE_RETENTION_SEC = 300;
const MIN_CONFIDENCE_THRESHOLD = 0.52;

/**
 * Pure helper to resolve the most likely visual speaker across a transcript segment's [startSec, endSec] window.
 * Never invents names when evidence is missing, simultaneous, or below threshold.
 */
export function resolveSpeakerForWindow(timeline, startSec, endSec) {
  if (!Array.isArray(timeline) || timeline.length === 0) {
    return {
      speakerName: "Speaker uncertain",
      identificationMethod: "unknown",
      confidence: 0,
      reason: "NO_VISUAL_TIMELINE",
    };
  }

  const winStart = Math.max(0, (Number(startSec) || 0) - 0.9);
  const winEnd = Math.max(winStart, (Number(endSec) || Number(startSec) || 0) + 0.35);

  let samples = timeline.filter((e) => e.timestampSec >= winStart && e.timestampSec <= winEnd);
  if (samples.length === 0) {
    // Fallback to nearest sample within 1.5s of startSec
    let nearest = null;
    let bestDist = 1.5;
    for (const ev of timeline) {
      const dist = Math.abs(ev.timestampSec - (Number(startSec) || 0));
      if (dist <= bestDist) {
        bestDist = dist;
        nearest = ev;
      }
    }
    if (nearest) samples = [nearest];
  }

  if (samples.length === 0) {
    return {
      speakerName: "Speaker uncertain",
      identificationMethod: "unknown",
      confidence: 0,
      reason: "NO_MATCHING_WINDOW_SAMPLES",
    };
  }

  const scoreBySpeaker = new Map();
  let totalWeight = 0;

  for (const s of samples) {
    const w = Math.max(0.05, Number(s.confidence) || 0.1);
    totalWeight += w;
    if (!s.speakerName || s.speakerName === "Speaker uncertain" || s.simultaneous) {
      continue;
    }
    const prev = scoreBySpeaker.get(s.speakerName) || { sum: 0, count: 0 };
    scoreBySpeaker.set(s.speakerName, {
      sum: prev.sum + w,
      count: prev.count + 1,
    });
  }

  if (scoreBySpeaker.size === 0) {
    return {
      speakerName: "Speaker uncertain",
      identificationMethod: "unknown",
      confidence: 0,
      reason: "UNCERTAIN_OR_SIMULTANEOUS",
    };
  }

  const ranked = Array.from(scoreBySpeaker.entries()).sort((a, b) => b[1].sum - a[1].sum);
  const [topName, topStats] = ranked[0];
  const avgConfidence = topStats.sum / topStats.count;
  const dominance = totalWeight > 0 ? topStats.sum / totalWeight : 0;

  if (avgConfidence < MIN_CONFIDENCE_THRESHOLD || dominance < 0.55) {
    return {
      speakerName: "Speaker uncertain",
      identificationMethod: "unknown",
      confidence: Number(avgConfidence.toFixed(2)),
      reason: "LOW_CONFIDENCE_OR_TIE",
    };
  }

  return {
    speakerName: topName,
    identificationMethod: "visual_ocr",
    confidence: Number(Math.min(0.99, avgConfidence).toFixed(2)),
    reason: "VISUAL_TEMPORAL_MATCH",
  };
}

export class VisualSpeakerSyncEngine {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.worker = null;
    this.ocr = new ParticipantOcrService();
    this.videoEl = null;
    this.scratchCanvas = null;
    this.scratchCtx = null;

    this.timer = null;
    this.frameId = 0;
    this.fps = 2;
    this.platformMode = "auto";
    this.enabled = true;
    this.getElapsedSeconds = () => 0;

    // Participant registry: Map<tileKey, RegistryEntry>
    this.registry = new Map();
    // Rolling timestamped speaker observations
    this.timeline = [];
    this.currentActive = {
      speakerName: "Speaker uncertain",
      confidence: 0,
      detectedPlatform: "generic",
      reason: "INITIALIZING",
      tiles: [],
      activeTile: null,
    };
  }

  start({ videoStream, fps = 2, platformMode = "auto", getElapsedSeconds }) {
    this.stop();

    if (!videoStream || videoStream.getVideoTracks().length === 0) {
      return false;
    }

    this.fps = Math.max(1, Math.min(5, Number(fps) || 2));
    this.platformMode = platformMode;
    this.getElapsedSeconds = getElapsedSeconds || (() => 0);
    this.registry.clear();
    this.timeline = [];

    this.videoEl = document.createElement("video");
    this.videoEl.muted = true;
    this.videoEl.playsInline = true;
    this.videoEl.srcObject = videoStream;
    this.videoEl.play().catch(() => {});

    this.scratchCanvas = document.createElement("canvas");
    this.scratchCanvas.width = ANALYSIS_WIDTH;
    this.scratchCanvas.height = ANALYSIS_HEIGHT;
    this.scratchCtx = this.scratchCanvas.getContext("2d", { willReadFrequently: true });

    this.worker = new Worker(
      new URL("../../workers/speakerVisionWorker.js", import.meta.url),
      { type: "module" }
    );

    this.worker.onmessage = (event) => {
      if (event.data?.type === "FRAME_RESULT") {
        this.handleFrameResult(event.data).catch(() => {});
      }
    };

    const intervalMs = Math.round(1000 / this.fps);
    this.timer = setInterval(() => this.sampleFrame(), intervalMs);
    this.cb.onVideoReady?.(this.videoEl);
    return true;
  }

  setPlatformMode(mode) {
    this.platformMode = mode || "auto";
  }

  setFps(fps) {
    const next = Math.max(1, Math.min(5, Number(fps) || 2));
    if (next === this.fps) return;
    this.fps = next;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = setInterval(() => this.sampleFrame(), Math.round(1000 / this.fps));
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  sampleFrame() {
    if (!this.enabled || !this.videoEl || !this.scratchCtx || !this.worker) return;
    if (this.videoEl.readyState < 2 || this.videoEl.videoWidth === 0) return;

    this.scratchCtx.drawImage(this.videoEl, 0, 0, ANALYSIS_WIDTH, ANALYSIS_HEIGHT);
    const imgData = this.scratchCtx.getImageData(0, 0, ANALYSIS_WIDTH, ANALYSIS_HEIGHT);
    const buffer = imgData.data.buffer;

    this.worker.postMessage(
      {
        type: "ANALYZE_FRAME",
        frameId: ++this.frameId,
        width: ANALYSIS_WIDTH,
        height: ANALYSIS_HEIGHT,
        buffer,
        platformMode: this.platformMode,
        timestampSec: this.getElapsedSeconds(),
      },
      [buffer]
    );
  }

  async handleFrameResult({ timestampSec, result }) {
    const nowMs = Date.now();

    // Mark all registry entries inactive first (do not confuse last speaker with current speaker!)
    for (const entry of this.registry.values()) {
      entry.isActive = false;
    }

    if (result.status !== "active_detected" || !result.activeTile) {
      this.timeline.push({
        timestampSec,
        speakerName: "Speaker uncertain",
        confidence: result.confidence || 0,
        simultaneous: Boolean(result.simultaneousSpeakers),
        reason: result.reason,
      });
      this.pruneTimeline(timestampSec);

      this.currentActive = {
        speakerName: "Speaker uncertain",
        confidence: result.confidence || 0,
        detectedPlatform: result.detectedPlatform,
        reason: result.reason,
        isLikelyScreenShare: result.isLikelyScreenShare,
        simultaneousSpeakers: result.simultaneousSpeakers,
        tiles: result.tiles || [],
        activeTile: null,
      };
      this.emitState();
      return;
    }

    const tile = result.activeTile;
    let entry = this.registry.get(tile.tileKey);
    if (!entry) {
      entry = {
        tileKey: tile.tileKey,
        participantName: null,
        tileBox: tile.box,
        detectionConfidence: tile.totalScore,
        ocrConfidence: 0,
        lastOcrAtMs: 0,
        lastActiveAt: timestampSec,
        isActive: true,
        platformDetected: tile.platform,
      };
      this.registry.set(tile.tileKey, entry);
    } else {
      entry.tileBox = tile.box;
      entry.detectionConfidence = tile.totalScore;
      entry.lastActiveAt = timestampSec;
      entry.isActive = true;
      entry.platformDetected = tile.platform;
    }

    // Trigger background OCR when nameplate hasn't been read or cache expired
    if (
      this.videoEl &&
      (!entry.participantName || nowMs - entry.lastOcrAtMs > OCR_REFRESH_MS)
    ) {
      entry.lastOcrAtMs = nowMs;
      const ocrRes = await this.ocr.recognizeNameplate(this.videoEl, tile.nameplateBox);
      if (ocrRes?.name) {
        // Require stronger confidence before overwriting an already-clean name
        if (!entry.participantName || ocrRes.confidence >= entry.ocrConfidence - 0.1) {
          entry.participantName = ocrRes.name;
          entry.ocrConfidence = ocrRes.confidence;
        }
      }
    }

    const combinedConfidence = entry.participantName
      ? Number(Math.min(0.99, entry.detectionConfidence * 0.6 + entry.ocrConfidence * 0.4).toFixed(2))
      : 0;

    const resolvedName =
      entry.participantName && combinedConfidence >= MIN_CONFIDENCE_THRESHOLD
        ? entry.participantName
        : "Speaker uncertain";

    this.timeline.push({
      timestampSec,
      speakerName: resolvedName,
      confidence: combinedConfidence,
      simultaneous: false,
      reason: entry.participantName ? "VISUAL_OCR_MATCH" : "OCR_PENDING_OR_UNREADABLE",
    });
    this.pruneTimeline(timestampSec);

    this.currentActive = {
      speakerName: resolvedName,
      confidence: combinedConfidence,
      detectedPlatform: tile.platform,
      reason: entry.participantName ? "ACTIVE_SPEAKER_IDENTIFIED" : "OCR_UNREADABLE",
      isLikelyScreenShare: false,
      simultaneousSpeakers: false,
      tiles: result.tiles || [],
      activeTile: tile,
    };

    this.emitState();
  }

  pruneTimeline(currentSec) {
    const cutoff = currentSec - TIMELINE_RETENTION_SEC;
    while (this.timeline.length > 0 && this.timeline[0].timestampSec < cutoff) {
      this.timeline.shift();
    }
  }

  resolveForTranscript(startSec, endSec) {
    return resolveSpeakerForWindow(this.timeline, startSec, endSec);
  }

  getParticipants() {
    return Array.from(this.registry.values())
      .filter((e) => e.participantName)
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  emitState() {
    this.cb.onStateChange?.({
      active: this.currentActive,
      participants: this.getParticipants(),
      allTilesCount: this.registry.size,
    });
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.ocr.terminate();
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    this.scratchCanvas = null;
    this.scratchCtx = null;
  }
}
