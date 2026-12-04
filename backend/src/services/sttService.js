import WebSocket from "ws";
import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";

/**
 * Streaming Speech-to-Text Bridge
 * Supports:
 *  1) Deepgram Nova-2 Live WebSocket (primary: real-time speaker diarization + word timestamps)
 *  2) Gemini 3.5 Transcribe Live WebSocket (secondary: real-time streaming ASR via @google/genai)
 *
 * Never fakes or simulates transcripts when credentials are unavailable.
 */
export function createSttSession({
  language = "en-US",
  provider = "auto",
  onStatus,
  onPartial,
  onFinal,
  onSpeakerDetected,
  onError,
}) {
  const useDeepgram =
    Boolean(env.deepgramApiKey) && (provider === "auto" || provider === "deepgram");
  const useGeminiLive =
    !useDeepgram &&
    Boolean(env.geminiApiKey) &&
    (provider === "auto" || provider === "gemini-live");

  if (!useDeepgram && !useGeminiLive) {
    return {
      ready: false,
      provider: "unconfigured",
      start: async () => {
        onError({
          code: "STT_NOT_CONFIGURED",
          message:
            "No streaming Speech-to-Text API key is configured. Set DEEPGRAM_API_KEY (recommended for live speaker diarization) or GEMINI_API_KEY in .env.",
        });
      },
      sendAudio: () => {},
      pause: () => {},
      resume: () => {},
      stop: async () => {},
    };
  }

  if (useDeepgram) {
    const dg = createDeepgramSession({
      language,
      onStatus,
      onPartial,
      onFinal,
      onSpeakerDetected,
      onError,
    });
    if (!env.geminiApiKey) return dg;

    // Wrap Deepgram with automatic fallback to Gemini 3.5 Transcribe Live if Deepgram fails
    let active = dg;
    return {
      ready: true,
      get provider() {
        return active.provider;
      },
      async start() {
        try {
          await dg.start();
        } catch {
          onStatus({
            status: "connected",
            provider: "gemini-live",
            message: "Deepgram unavailable; switched to Gemini 3.5 Transcribe Live.",
          });
          active = createGeminiLiveSession({
            language,
            onStatus,
            onPartial,
            onFinal,
            onError,
          });
          await active.start();
        }
      },
      sendAudio: (buf, ts) => active.sendAudio(buf, ts),
      pause: () => active.pause(),
      resume: () => active.resume(),
      stop: () => active.stop(),
    };
  }

  return createGeminiLiveSession({
    language,
    onStatus,
    onPartial,
    onFinal,
    onError,
  });
}

function createDeepgramSession({
  language,
  onStatus,
  onPartial,
  onFinal,
  onSpeakerDetected,
  onError,
}) {
  let dgWs = null;
  let keepAliveTimer = null;
  let lastAudioReceivedAt = Date.now();
  let lastClientOffsetSec = 0;
  let closed = false;
  let lastSpeakerLabel = "Speaker 1";
  const knownSpeakers = new Set();

  const rawLang = String(language || "en-US").trim();
  const langCode = rawLang === "multi" ? "multi" : rawLang.split("-")[0] || "en";
  const url =
    `wss://api.deepgram.com/v1/listen` +
    `?model=nova-3` +
    `&encoding=linear16` +
    `&sample_rate=16000` +
    `&channels=1` +
    `&interim_results=true` +
    `&punctuate=true` +
    `&smart_format=true` +
    `&diarize=true` +
    `&endpointing=300` +
    `&language=${encodeURIComponent(langCode)}`;

  return {
    ready: true,
    provider: "deepgram",
    async start() {
      return new Promise((resolve, reject) => {
        dgWs = new WebSocket(url, {
          headers: { Authorization: `Token ${env.deepgramApiKey}` },
        });

        dgWs.on("open", () => {
          onStatus({
            status: "connected",
            provider: "deepgram",
            message: "Connected to Deepgram Nova-3 Live Streaming STT (diarization active)",
          });
          keepAliveTimer = setInterval(() => {
            if (dgWs && dgWs.readyState === WebSocket.OPEN) {
              dgWs.send(JSON.stringify({ type: "KeepAlive" }));
            }
          }, 8000);
          resolve();
        });

        dgWs.on("message", (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            const alt = msg.channel?.alternatives?.[0];
            const text = alt?.transcript?.trim();
            if (!text) return;

            const latencyMs = Math.max(0, Date.now() - lastAudioReceivedAt);
            const words = Array.isArray(alt?.words) ? alt.words : [];

            if (msg.is_final && words.length > 0 && words.some((w) => typeof w.speaker === "number")) {
              // Group contiguous words by diarized speaker
              const turns = [];
              for (const w of words) {
                const token = w.punctuated_word || w.word || "";
                if (!token) continue;
                const speakerNum = typeof w.speaker === "number" ? w.speaker + 1 : 1;
                const speakerLabel = `Speaker ${speakerNum}`;
                lastSpeakerLabel = speakerLabel;
                if (!knownSpeakers.has(speakerLabel)) {
                  knownSpeakers.add(speakerLabel);
                  onSpeakerDetected?.({ speakerLabel, identificationMethod: "diarization" });
                }
                const start = typeof w.start === "number" ? w.start : lastClientOffsetSec;
                const end = typeof w.end === "number" ? w.end : start;

                const prev = turns[turns.length - 1];
                if (prev && prev.speakerLabel === speakerLabel) {
                  prev.text += ` ${token}`;
                  prev.endTime = Math.max(prev.endTime, end);
                } else {
                  turns.push({
                    speakerLabel,
                    text: token,
                    startTime: start,
                    endTime: end,
                    confidence: alt?.confidence ?? 0.95,
                  });
                }
              }

              for (const turn of turns) {
                onFinal({
                  speakerLabel: turn.speakerLabel,
                  identificationMethod: "diarization",
                  text: turn.text.trim(),
                  startTime: turn.startTime,
                  endTime: turn.endTime,
                  confidence: turn.confidence,
                  latencyMs,
                });
              }
              return;
            }

            const hasSpeakerIdx = typeof words[0]?.speaker === "number";
            const speakerLabel = hasSpeakerIdx
              ? `Speaker ${words[0].speaker + 1}`
              : lastSpeakerLabel;
            if (hasSpeakerIdx) {
              lastSpeakerLabel = speakerLabel;
            }
            const identificationMethod = "diarization";
            if (!knownSpeakers.has(speakerLabel)) {
              knownSpeakers.add(speakerLabel);
              onSpeakerDetected?.({ speakerLabel, identificationMethod });
            }

            const startTime =
              typeof msg.start === "number" ? msg.start : lastClientOffsetSec;
            const endTime =
              typeof msg.duration === "number" ? startTime + msg.duration : startTime;

            if (msg.is_final) {
              onFinal({
                speakerLabel,
                identificationMethod,
                text,
                startTime,
                endTime,
                confidence: alt?.confidence ?? 0.95,
                latencyMs,
              });
            } else {
              onPartial({
                speakerLabel,
                identificationMethod,
                text,
                startTime,
                endTime,
                latencyMs,
              });
            }
          } catch {
            // Ignore malformed JSON frames
          }
        });

        dgWs.on("error", (err) => {
          onError({
            code: "STT_PROVIDER_ERROR",
            message: `Deepgram WebSocket error: ${err?.message || "Connection failed"}`,
          });
          if (!closed) reject(err);
        });

        dgWs.on("close", (code) => {
          if (keepAliveTimer) clearInterval(keepAliveTimer);
          if (!closed && code !== 1000) {
            onStatus({
              status: "disconnected",
              provider: "deepgram",
              message: `Deepgram stream closed (code ${code})`,
            });
          }
        });
      });
    },
    sendAudio(pcmBuffer, clientTimestampSec = 0) {
      lastAudioReceivedAt = Date.now();
      lastClientOffsetSec = clientTimestampSec;
      if (dgWs && dgWs.readyState === WebSocket.OPEN) {
        dgWs.send(pcmBuffer);
      }
    },
    pause() {
      // KeepAlive keeps Deepgram stream open while paused without closing session
    },
    resume() {},
    async stop() {
      closed = true;
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      if (dgWs && dgWs.readyState === WebSocket.OPEN) {
        try {
          dgWs.send(JSON.stringify({ type: "CloseStream" }));
          await new Promise((r) => setTimeout(r, 250));
          dgWs.close(1000);
        } catch {
          // Ignore close errors
        }
      }
      dgWs = null;
    },
  };
}

function createGeminiLiveSession({ language, onStatus, onPartial, onFinal, onError }) {
  let session = null;
  let lastAudioReceivedAt = Date.now();
  let lastClientOffsetSec = 0;
  let currentTurnStartSec = null;
  let lastCommittedPrefix = "";
  let closed = false;

  return {
    ready: true,
    provider: "gemini-live",
    async start() {
      const ai = new GoogleGenAI({ apiKey: env.geminiApiKey, apiVersion: "v1beta" });
      session = await ai.live.connect({
        model: "gemini-3.5-transcribe-live",
        config: {
          responseModalities: ["text"],
          inputAudioTranscription: {
            mode: "smart",
          },
        },
        callbacks: {
          onopen: () => {
            onStatus({
              status: "connected",
              provider: "gemini-live",
              message: "Connected to Gemini 3.5 Transcribe Live (WebSocket streaming)",
            });
          },
          onmessage: (msg) => {
            const latencyMs = Math.max(0, Date.now() - lastAudioReceivedAt);
            const interimText = msg.serverContent?.interimInputTranscription?.text?.trim();
            if (interimText) {
              if (currentTurnStartSec === null) currentTurnStartSec = lastClientOffsetSec;
              onPartial({
                speakerLabel: "Unknown Speaker",
                identificationMethod: "unknown",
                text: interimText,
                startTime: currentTurnStartSec,
                endTime: lastClientOffsetSec,
                latencyMs,
              });
            }

            const finalText = msg.serverContent?.inputTranscription?.text?.trim();
            if (finalText) {
              // Strip cumulative prefix if Gemini repeats earlier sentences in the same session
              let deltaText = finalText;
              if (
                lastCommittedPrefix &&
                finalText.toLowerCase().startsWith(lastCommittedPrefix.toLowerCase())
              ) {
                deltaText = finalText.slice(lastCommittedPrefix.length).trim();
              }
              lastCommittedPrefix = finalText;

              const start = currentTurnStartSec ?? lastClientOffsetSec;
              currentTurnStartSec = null;
              if (deltaText) {
                onFinal({
                  speakerLabel: "Unknown Speaker",
                  identificationMethod: "unknown",
                  text: deltaText,
                  startTime: start,
                  endTime: Math.max(start, lastClientOffsetSec),
                  confidence: 0.94,
                  latencyMs,
                });
              }
            }
          },
          onerror: (err) => {
            onError({
              code: "STT_PROVIDER_ERROR",
              message: `Gemini Live transcription error: ${err?.message || "Connection error"}`,
            });
          },
          onclose: () => {
            if (!closed) {
              onStatus({
                status: "disconnected",
                provider: "gemini-live",
                message: "Gemini Live transcription session closed.",
              });
            }
          },
        },
      });
    },
    sendAudio(pcmBuffer, clientTimestampSec = 0) {
      lastAudioReceivedAt = Date.now();
      lastClientOffsetSec = clientTimestampSec;
      if (session) {
        session.sendRealtimeInput({
          audio: {
            data: pcmBuffer.toString("base64"),
            mimeType: "audio/pcm;rate=16000",
          },
        });
      }
    },
    pause() {
      if (session) {
        session.sendRealtimeInput({ audioStreamEnd: true });
      }
    },
    resume() {},
    async stop() {
      closed = true;
      if (session) {
        try {
          session.sendRealtimeInput({ audioStreamEnd: true });
          await new Promise((r) => setTimeout(r, 200));
          session.close();
        } catch {
          // Ignore close errors
        }
      }
      session = null;
    },
  };
}
