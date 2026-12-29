import { WebSocketServer, WebSocket } from "ws";
import { createSttSession } from "../services/sttService.js";
import {
  addTranscriptSegment,
  ensureSpeaker,
  pauseMeetingRecording,
  resumeMeetingRecording,
  startMeetingRecording,
  stopMeetingRecording,
} from "../database/meetingRepository.js";
import { isValidUuid, newUuid } from "../utils/tokens.js";

import { sessionFromCookie } from "../services/authService.js";
import { originAllowed, requireMeetingOwner } from "../middleware/auth.js";

const meetingSubscribers = new Map();
const sessionSockets = new Map();

export function disconnectSession(token) {
  if (!token) return;
  for (const ws of sessionSockets.get(token) || []) ws.close(1008, "Session ended");
}

export function resolveVisualSpeakerForWindow(timeline, startSec, endSec) {
  if (!Array.isArray(timeline) || timeline.length === 0) {
    return null;
  }

  const winStart = Math.max(0, (Number(startSec) || 0) - 0.9);
  const winEnd = Math.max(winStart, (Number(endSec) || Number(startSec) || 0) + 0.35);

  let samples = timeline.filter((e) => e.timestampSec >= winStart && e.timestampSec <= winEnd);
  if (samples.length === 0) {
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
  if (samples.length === 0) return null;

  const bySpeaker = new Map();
  let totalWeight = 0;

  for (const s of samples) {
    const w = Math.max(0.05, Number(s.confidence) || 0.1);
    totalWeight += w;
    if (!s.speakerName || s.speakerName === "Speaker uncertain" || s.simultaneous) {
      continue;
    }
    const prev = bySpeaker.get(s.speakerName) || { sum: 0, count: 0 };
    bySpeaker.set(s.speakerName, { sum: prev.sum + w, count: prev.count + 1 });
  }

  if (bySpeaker.size === 0) {
    return { speakerName: "Speaker uncertain", identificationMethod: "unknown", confidence: 0 };
  }

  const ranked = Array.from(bySpeaker.entries()).sort((a, b) => b[1].sum - a[1].sum);
  const [topName, topStats] = ranked[0];
  const avgConfidence = topStats.sum / topStats.count;
  const dominance = totalWeight > 0 ? topStats.sum / totalWeight : 0;

  if (avgConfidence < 0.52 || dominance < 0.55) {
    return {
      speakerName: "Speaker uncertain",
      identificationMethod: "unknown",
      confidence: Number(avgConfidence.toFixed(2)),
    };
  }

  return {
    speakerName: topName,
    identificationMethod: "visual_ocr",
    confidence: Number(Math.min(0.99, avgConfidence).toFixed(2)),
  };
}

function subscribeSocket(meetingId, ws) {
  if (!meetingSubscribers.has(meetingId)) {
    meetingSubscribers.set(meetingId, new Set());
  }
  meetingSubscribers.get(meetingId).add(ws);
}

function unsubscribeSocket(meetingId, ws) {
  const set = meetingSubscribers.get(meetingId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    meetingSubscribers.delete(meetingId);
  }
}

export function broadcastToMeeting(meetingId, payload) {
  const set = meetingSubscribers.get(meetingId);
  if (!set) return;
  const serialized = JSON.stringify(payload);
  for (const client of set) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

export function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", async (req, socket, head) => {
    const { pathname } = new URL(req.url || "/", "http://localhost");
    if (pathname !== "/ws/transcribe" && pathname !== "/ws") return socket.destroy();
    const reject = (status) => {
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    if (!originAllowed(req.headers.origin)) return reject("403 Forbidden");
    try {
      const session = await sessionFromCookie(req.headers.cookie);
      if (!session) return reject("401 Unauthorized");
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, session);
      });
    } catch {
      reject("500 Internal Server Error");
    }
  });

  wss.on("connection", (ws, _req, session) => {
    if (!sessionSockets.has(session.token)) sessionSockets.set(session.token, new Set());
    sessionSockets.get(session.token).add(ws);
    const expire = setTimeout(() => ws.close(1008, "Session expired"),
      Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
    expire.unref();
    let activeMeetingId = null;
    let subscribedMeetingId = null;
    let sttSession = null;
    let isPaused = false;
    let lastSeq = -1;
    let activePartialId = newUuid();
    let currentSpeakerHint = null;
    let lastTimestampSec = 0;
    const visualTimeline = [];

    const send = (payload) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    send({
      type: "connection_status",
      status: "connected",
      message: "WebSocket connected to Vinxa real-time audio server.",
    });

    const handleAudioChunk = (pcmBuffer, seq, timestampSec) => {
      if (!activeMeetingId || isPaused || !sttSession || !sttSession.ready) return;
      if (typeof seq === "number") {
        if (seq <= lastSeq) {
          return;
        }
        lastSeq = seq;
      }
      if (typeof timestampSec === "number" && timestampSec >= 0) {
        lastTimestampSec = timestampSec;
      }
      sttSession.sendAudio(pcmBuffer, lastTimestampSec);
    };

    const cleanupStt = async () => {
      if (sttSession) {
        const s = sttSession;
        sttSession = null;
        await s.stop();
      }
    };

    ws.on("message", async (data, isBinary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (buf.length > 12) {
          const seq = buf.readUInt32LE(0);
          const timestampSec = buf.readDoubleLE(4);
          const pcmPayload = buf.subarray(12);
          handleAudioChunk(pcmPayload, seq, timestampSec);
        }
        return;
      }

      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        send({
          type: "transcription_error",
          code: "INVALID_MESSAGE",
          message: "Malformed WebSocket JSON control frame.",
        });
        return;
      }

      try {
        switch (msg.type) {
          case "ping": {
            send({
              type: "pong",
              clientTs: msg.clientTs ?? Date.now(),
              serverTs: Date.now(),
            });
            break;
          }

          case "subscribe_meeting": {
            if (isValidUuid(msg.meetingId)) {
              await requireMeetingOwner(msg.meetingId, session.user.id);
              if (subscribedMeetingId && subscribedMeetingId !== msg.meetingId) {
                unsubscribeSocket(subscribedMeetingId, ws);
              }
              subscribedMeetingId = msg.meetingId;
              subscribeSocket(subscribedMeetingId, ws);
            }
            break;
          }

          case "unsubscribe_meeting": {
            if (subscribedMeetingId) {
              unsubscribeSocket(subscribedMeetingId, ws);
              subscribedMeetingId = null;
            }
            break;
          }

          case "start_recording": {
            const meetingId = msg.meetingId;
            if (!isValidUuid(meetingId)) {
              send({
                type: "transcription_error",
                code: "INVALID_MEETING_ID",
                message: "A valid meetingId UUID is required to start recording.",
              });
              return;
            }

            const meeting = await requireMeetingOwner(meetingId, session.user.id);
            await cleanupStt();

            activeMeetingId = meetingId;
            if (subscribedMeetingId && subscribedMeetingId !== meetingId) {
              unsubscribeSocket(subscribedMeetingId, ws);
            }
            subscribedMeetingId = meetingId;
            subscribeSocket(meetingId, ws);

            isPaused = false;
            lastSeq = -1;
            lastTimestampSec = Number(msg.offsetSec || 0);
            activePartialId = newUuid();
            currentSpeakerHint = msg.speakerLabel || null;

            await startMeetingRecording(meetingId, {
              audioSource: msg.audioSource || meeting.audioSource,
              language: msg.language || meeting.language,
            });

            sttSession = createSttSession({
              language: msg.language || meeting.language || "en-US",
              provider: msg.provider || "auto",
              onStatus: (statusPayload) => {
                send({ type: "connection_status", ...statusPayload });
              },
              onSpeakerDetected: async ({ speakerLabel, identificationMethod }) => {
                try {
                  const sp = await ensureSpeaker(meetingId, speakerLabel, {
                    identificationMethod: identificationMethod || "diarization",
                    platformSource: "browser_audio",
                  });
                  broadcastToMeeting(meetingId, { type: "speaker_detected", speaker: sp });
                } catch {
                  // Ignore non-fatal speaker pre-registration error
                }
              },
              onPartial: async (partial) => {
                const visualMatch = resolveVisualSpeakerForWindow(
                  visualTimeline,
                  partial.startTime,
                  partial.endTime
                );

                let label = "Speaker uncertain";
                let displayName = "Speaker uncertain";
                let method = "unknown";
                let confidence = partial.confidence ?? null;

                if (currentSpeakerHint) {
                  label = currentSpeakerHint;
                  displayName = currentSpeakerHint;
                  method = "manual_mapping";
                } else if (visualMatch?.identificationMethod === "visual_ocr") {
                  label = `visual:${visualMatch.speakerName}`;
                  displayName = visualMatch.speakerName;
                  method = "visual_ocr";
                  confidence = visualMatch.confidence;
                } else if (partial.identificationMethod === "diarization" && partial.speakerLabel) {
                  label = partial.speakerLabel;
                  displayName = partial.speakerLabel;
                  method = "diarization";
                } else if (visualMatch?.speakerName === "Speaker uncertain") {
                  label = "Speaker uncertain";
                  displayName = "Speaker uncertain";
                  method = "unknown";
                  confidence = visualMatch.confidence;
                }

                let resolvedName = displayName;
                let speakerId = null;
                let colorHex = "#22d3ee";
                try {
                  const sp = await ensureSpeaker(meetingId, label, {
                    displayName,
                    identificationMethod: method,
                    platformSource: method === "visual_ocr" ? "browser_tab_ocr" : "browser_audio",
                  });
                  resolvedName = sp.displayName;
                  speakerId = sp.id;
                  colorHex = sp.colorHex;
                } catch {
                  // Fall back to raw label
                }

                send({
                  type: "transcript_partial",
                  transcript_id: activePartialId,
                  segmentId: activePartialId,
                  meeting_id: meetingId,
                  meetingId,
                  speaker_id: speakerId,
                  speakerId,
                  speakerLabel: label,
                  speaker_name: resolvedName,
                  speakerName: resolvedName,
                  colorHex,
                  transcript_text: partial.text,
                  text: partial.text,
                  start_time: partial.startTime,
                  startTime: partial.startTime,
                  end_time: partial.endTime,
                  endTime: partial.endTime,
                  identification_method: method,
                  identificationMethod: method,
                  confidence,
                  isFinal: false,
                  latencyMs: partial.latencyMs,
                });
              },
              onFinal: async (finalSeg) => {
                const visualMatch = resolveVisualSpeakerForWindow(
                  visualTimeline,
                  finalSeg.startTime,
                  finalSeg.endTime
                );

                let label = "Speaker uncertain";
                let displayName = "Speaker uncertain";
                let method = "unknown";
                let confidence = finalSeg.confidence ?? null;

                if (currentSpeakerHint) {
                  label = currentSpeakerHint;
                  displayName = currentSpeakerHint;
                  method = "manual_mapping";
                } else if (visualMatch?.identificationMethod === "visual_ocr") {
                  label = `visual:${visualMatch.speakerName}`;
                  displayName = visualMatch.speakerName;
                  method = "visual_ocr";
                  confidence = visualMatch.confidence;
                } else if (finalSeg.identificationMethod === "diarization" && finalSeg.speakerLabel) {
                  label = finalSeg.speakerLabel;
                  displayName = finalSeg.speakerLabel;
                  method = "diarization";
                } else if (visualMatch?.speakerName === "Speaker uncertain") {
                  label = "Speaker uncertain";
                  displayName = "Speaker uncertain";
                  method = "unknown";
                  confidence = visualMatch.confidence ?? confidence;
                }

                const replacedPartialId = activePartialId;
                activePartialId = newUuid();

                try {
                  const saved = await addTranscriptSegment({
                    meetingId,
                    speakerLabel: label,
                    displayName,
                    identificationMethod: method,
                    platformSource: method === "visual_ocr" ? "browser_tab_ocr" : "browser_audio",
                    text: finalSeg.text,
                    startTime: finalSeg.startTime,
                    endTime: finalSeg.endTime,
                    isFinal: true,
                    confidence,
                  });

                  broadcastToMeeting(meetingId, {
                    type: "transcript_final",
                    replacesPartialId: replacedPartialId,
                    segmentId: saved.id,
                    ...saved,
                    latencyMs: finalSeg.latencyMs,
                  });
                } catch (err) {
                  send({
                    type: "transcription_error",
                    code: "DB_WRITE_FAILED",
                    message: `Failed to save transcript segment: ${err?.message || "Unknown error"}`,
                  });
                }
              },
              onError: (errPayload) => {
                send({ type: "transcription_error", ...errPayload });
              },
            });

            await sttSession.start();

            send({
              type: "recording_started",
              meetingId,
              provider: sttSession.provider,
              startedAt: new Date().toISOString(),
            });
            break;
          }

          case "audio_chunk": {
            if (typeof msg.dataBase64 === "string") {
              const pcmBuffer = Buffer.from(msg.dataBase64, "base64");
              handleAudioChunk(pcmBuffer, msg.seq, msg.timestampSec);
            }
            break;
          }

          case "speaker_hint": {
            currentSpeakerHint = msg.speakerLabel || null;
            break;
          }

          case "visual_speaker_observation": {
            if (!activeMeetingId) return;
            visualTimeline.push({
              timestampSec: Number(msg.timestampSec) || lastTimestampSec,
              speakerName: String(msg.speakerName || "Speaker uncertain"),
              confidence: Number(msg.confidence) || 0,
              simultaneous: Boolean(msg.simultaneous),
              reason: msg.reason || "",
            });
            if (visualTimeline.length > 600) {
              visualTimeline.shift();
            }
            break;
          }

          case "pause_recording": {
            if (!activeMeetingId) return;
            isPaused = true;
            sttSession?.pause();
            await pauseMeetingRecording(activeMeetingId);
            send({
              type: "connection_status",
              status: "paused",
              message: "Recording paused.",
            });
            break;
          }

          case "resume_recording": {
            if (!activeMeetingId) return;
            isPaused = false;
            sttSession?.resume();
            await resumeMeetingRecording(activeMeetingId);
            send({
              type: "connection_status",
              status: "recording",
              message: "Recording resumed.",
            });
            break;
          }

          case "stop_recording": {
            if (!activeMeetingId) return;
            const stoppingId = activeMeetingId;
            await cleanupStt();
            const stopped = await stopMeetingRecording(stoppingId, {
              duration: msg.duration,
            });
            activeMeetingId = null;
            isPaused = false;
            send({
              type: "recording_stopped",
              meetingId: stoppingId,
              duration: stopped.duration,
              endedAt: stopped.endedAt,
            });
            break;
          }

          default:
            break;
        }
      } catch (err) {
        send({
          type: "transcription_error",
          code: err?.code || "WS_HANDLER_ERROR",
          message: err?.message || "WebSocket command failed.",
        });
      }
    });

    ws.on("close", async () => {
      clearTimeout(expire);
      const sockets = sessionSockets.get(session.token);
      sockets?.delete(ws);
      if (!sockets?.size) sessionSockets.delete(session.token);
      await cleanupStt();
      if (subscribedMeetingId) {
        unsubscribeSocket(subscribedMeetingId, ws);
        subscribedMeetingId = null;
      }
      if (activeMeetingId) {
        try {
          await stopMeetingRecording(activeMeetingId, { duration: Math.round(lastTimestampSec) });
        } catch {
          // Ignore cleanup errors
        }
        activeMeetingId = null;
      }
    });
  });

  return wss;
}
