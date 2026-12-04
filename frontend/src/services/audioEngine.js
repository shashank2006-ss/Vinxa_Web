/**
 * Vinxa Web Audio Recording & WebSocket Streaming Engine
 * Implements:
 *  - Microphone capture (getUserMedia)
 *  - Browser-tab capture (getDisplayMedia + tab-audio guard + native stop-sharing detection)
 *  - Dual-source AudioContext mixing + AnalyserNode live waveform data
 *  - MediaRecorder continuous chunking (250ms) for in-session audio playback
 *  - 16kHz PCM WebSocket binary streaming with monotonic sequence IDs & reconnect recovery
 */

function buildWsUrl() {
  const configured = import.meta.env.VITE_WS_BASE_URL;
  if (configured) {
    return `${configured.replace(/\/+$/, "")}/ws/transcribe`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/transcribe`;
}

function downsampleToInt16(float32, inputRate, targetRate = 16000) {
  if (inputRate === targetRate) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputRate / targetRate;
  const newLen = Math.max(1, Math.round(float32.length / ratio));
  const out = new Int16Array(newLen);
  let outIdx = 0;
  let inIdx = 0;

  while (outIdx < newLen) {
    const nextInIdx = Math.min(float32.length, Math.round((outIdx + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let i = inIdx; i < nextInIdx; i++) {
      sum += float32[i];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[outIdx] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    outIdx++;
    inIdx = nextInIdx;
  }

  return out;
}

function encodeAudioFrame(seq, elapsedSec, int16Samples) {
  const headerBytes = 12;
  const buf = new ArrayBuffer(headerBytes + int16Samples.byteLength);
  const view = new DataView(buf);
  view.setUint32(0, seq, true);
  view.setFloat64(4, elapsedSec, true);
  new Uint8Array(buf, headerBytes).set(
    new Uint8Array(int16Samples.buffer, int16Samples.byteOffset, int16Samples.byteLength)
  );
  return buf;
}

export class VinxaAudioEngine {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.audioCtx = null;
    this.micStream = null;
    this.tabStream = null;
    this.mixedDestination = null;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.analyser = null;
    this.analyserData = null;
    this.processor = null;
    this.ws = null;

    this.state = "idle"; // idle | recording | paused | stopping
    this.seq = 0;
    this.accumulatedMs = 0;
    this.segmentStartedAt = 0;
    this.rafId = null;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;

    this.meetingId = null;
    this.audioSource = "microphone";
    this.language = "en-US";
  }

  getElapsedSeconds() {
    if (this.state === "recording" && this.segmentStartedAt > 0) {
      return (this.accumulatedMs + (Date.now() - this.segmentStartedAt)) / 1000;
    }
    return this.accumulatedMs / 1000;
  }

  async start({ meetingId, audioSource = "microphone", language = "en-US" }) {
    if (this.state === "recording" || this.state === "paused") {
      return;
    }

    this.meetingId = meetingId;
    this.audioSource = audioSource;
    this.language = language;
    this.seq = 0;
    this.accumulatedMs = 0;
    this.recordedChunks = [];
    this.reconnectAttempts = 0;

    try {
      // 1. Acquire requested audio streams
      if (audioSource === "microphone" || audioSource === "both") {
        try {
          this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          this.cb.onMicStatus?.("granted");
        } catch (err) {
          this.cb.onMicStatus?.("denied");
          throw new Error(
            err?.name === "NotAllowedError"
              ? "Microphone permission was denied. Please allow microphone access in your browser address bar."
              : `Microphone unavailable: ${err?.message || "Device error"}`
          );
        }
      }

      if (audioSource === "browser_tab" || audioSource === "both") {
        try {
          this.tabStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
        } catch (err) {
          this.releaseStreams();
          const cancelled = err?.name === "NotAllowedError" || err?.name === "AbortError";
          this.cb.onTabStatus?.(cancelled ? "cancelled" : "error");
          throw new Error(
            cancelled
              ? "Browser tab sharing was cancelled before starting."
              : `Unable to capture browser tab: ${err?.message || "Unknown error"}`
          );
        }

        const audioTracks = this.tabStream.getAudioTracks();
        if (audioTracks.length === 0) {
          this.releaseStreams();
          this.cb.onTabStatus?.("no_audio");
          throw new Error(
            'No audio track found in the shared tab. Re-try and make sure "Also share tab audio" is checked.'
          );
        }

        this.cb.onTabStatus?.("sharing");

        // Listen for user clicking browser's "Stop sharing" button
        const stopListener = () => {
          if (this.state === "recording" || this.state === "paused") {
            this.cb.onTabStatus?.("ended");
            this.cb.onRemoteShareEnded?.();
          }
        };
        audioTracks[0].addEventListener("ended", stopListener, { once: true });
        const videoTracks = this.tabStream.getVideoTracks();
        if (videoTracks[0]) {
          videoTracks[0].addEventListener("ended", stopListener, { once: true });
          this.cb.onTabVideoStream?.(new MediaStream([videoTracks[0]]));
        }
      }

      // 2. Build Web Audio graph (mixing, AnalyserNode waveform, PCM 16kHz extraction)
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioContextCtor();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }

      this.mixedDestination = this.audioCtx.createMediaStreamDestination();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.78;
      this.analyserData = new Uint8Array(this.analyser.frequencyBinCount);

      const mixBus = this.audioCtx.createGain();
      mixBus.gain.value = 1.0;

      if (this.micStream) {
        const micSource = this.audioCtx.createMediaStreamSource(this.micStream);
        micSource.connect(mixBus);
      }

      if (this.tabStream && this.tabStream.getAudioTracks().length > 0) {
        const tabAudioOnly = new MediaStream(this.tabStream.getAudioTracks());
        const tabSource = this.audioCtx.createMediaStreamSource(tabAudioOnly);
        tabSource.connect(mixBus);
      }

      mixBus.connect(this.analyser);
      mixBus.connect(this.mixedDestination);

      // 3. Start MediaRecorder (250ms chunks for reliable local audio playback)
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) =>
        MediaRecorder.isTypeSupported(t)
      );
      this.mediaRecorder = new MediaRecorder(
        this.mixedDestination.stream,
        mimeType ? { mimeType } : undefined
      );
      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.recordedChunks.push(ev.data);
        }
      };
      this.mediaRecorder.onerror = () => {
        this.cb.onError?.("MediaRecorder encountered an unexpected audio encoding error.");
      };
      this.mediaRecorder.start(250);

      // 4. Connect WebSocket & stream PCM chunks
      this.state = "recording";
      this.segmentStartedAt = Date.now();
      await this.connectWebSocket();

      // ScriptProcessorNode (4096 samples ~85ms at 48kHz) -> buffered to ~200ms chunks
      let pcmAccumulator = [];
      let pcmSampleCount = 0;
      const targetChunkSamples = Math.round(this.audioCtx.sampleRate * 0.18);

      this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0;

      mixBus.connect(this.processor);
      this.processor.connect(silentGain);
      silentGain.connect(this.audioCtx.destination);

      this.processor.onaudioprocess = (event) => {
        if (this.state !== "recording") return;
        const input = event.inputBuffer.getChannelData(0);
        pcmAccumulator.push(new Float32Array(input));
        pcmSampleCount += input.length;

        if (pcmSampleCount >= targetChunkSamples) {
          const merged = new Float32Array(pcmSampleCount);
          let offset = 0;
          for (const block of pcmAccumulator) {
            merged.set(block, offset);
            offset += block.length;
          }
          pcmAccumulator = [];
          pcmSampleCount = 0;

          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            const int16 = downsampleToInt16(merged, this.audioCtx.sampleRate, 16000);
            const seq = this.seq++;
            const frame = encodeAudioFrame(seq, this.getElapsedSeconds(), int16);
            this.ws.send(frame);
          }
        }
      };

      this.startWaveformLoop();
    } catch (err) {
      await this.cleanup();
      throw err;
    }
  }

  async connectWebSocket() {
    return new Promise((resolve, reject) => {
      const wsUrl = buildWsUrl();
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.cb.onConnectionStatus?.({ status: "connected", message: "WebSocket connected" });

        ws.send(
          JSON.stringify({
            type: "start_recording",
            meetingId: this.meetingId,
            audioSource: this.audioSource,
            language: this.language,
            offsetSec: this.getElapsedSeconds(),
          })
        );

        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: "ping", clientTs: Date.now() }));
          }
        }, 4000);

        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          switch (msg.type) {
            case "pong":
              if (typeof msg.clientTs === "number") {
                this.cb.onRtt?.(Math.max(1, Date.now() - msg.clientTs));
              }
              break;
            case "connection_status":
              this.cb.onConnectionStatus?.(msg);
              break;
            case "recording_started":
              this.cb.onRecordingStarted?.(msg);
              break;
            case "transcript_partial":
              this.cb.onPartial?.(msg);
              break;
            case "transcript_final":
              this.cb.onFinal?.(msg);
              break;
            case "speaker_detected":
              this.cb.onSpeakerDetected?.(msg.speaker);
              break;
            case "speaker_updated":
              this.cb.onSpeakerUpdated?.(msg.speaker);
              break;
            case "speakers_merged":
              this.cb.onSpeakersMerged?.(msg);
              break;
            case "segment_reassigned":
              this.cb.onSegmentReassigned?.(msg.segment);
              break;
            case "transcription_error":
              this.cb.onTranscriptionError?.(msg);
              break;
            case "recording_stopped":
              this.cb.onRecordingStopped?.(msg);
              break;
            default:
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error("Could not establish WebSocket connection to transcription server."));
        }
      };

      ws.onclose = () => {
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.state === "recording" || this.state === "paused") {
          this.cb.onConnectionStatus?.({
            status: "reconnecting",
            message: "WebSocket disconnected. Attempting to reconnect...",
          });
          this.scheduleReconnect();
        }
      };
    });
  }

  scheduleReconnect() {
    if (this.reconnectTimer || (this.state !== "recording" && this.state !== "paused")) return;
    if (this.reconnectAttempts >= 5) {
      this.cb.onConnectionStatus?.({
        status: "disconnected",
        message: "Unable to reconnect to transcription server.",
      });
      return;
    }

    const delayMs = Math.min(8000, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.state === "recording" || this.state === "paused") {
        this.connectWebSocket().catch(() => {
          this.scheduleReconnect();
        });
      }
    }, delayMs);
  }

  pause() {
    if (this.state !== "recording") return;
    this.accumulatedMs += Date.now() - this.segmentStartedAt;
    this.segmentStartedAt = 0;
    this.state = "paused";

    if (this.mediaRecorder && this.mediaRecorder.state === "recording") {
      this.mediaRecorder.pause();
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "pause_recording" }));
    }
  }

  resume() {
    if (this.state !== "paused") return;
    this.segmentStartedAt = Date.now();
    this.state = "recording";

    if (this.mediaRecorder && this.mediaRecorder.state === "paused") {
      this.mediaRecorder.resume();
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "resume_recording" }));
    }
  }

  setSpeakerHint(speakerLabel) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "speaker_hint", speakerLabel }));
    }
  }

  sendVisualObservation({ timestampSec, speakerName, confidence, simultaneous = false, reason }) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.state === "recording") {
      this.ws.send(
        JSON.stringify({
          type: "visual_speaker_observation",
          timestampSec,
          speakerName,
          confidence,
          simultaneous,
          reason,
        })
      );
    }
  }

  startWaveformLoop() {
    const tick = () => {
      if (this.state !== "recording" && this.state !== "paused") return;
      if (this.analyser && this.analyserData) {
        if (this.state === "paused") {
          this.cb.onWaveform?.(new Uint8Array(this.analyserData.length), 0);
        } else {
          this.analyser.getByteFrequencyData(this.analyserData);
          let sum = 0;
          for (let i = 0; i < this.analyserData.length; i++) {
            sum += this.analyserData[i];
          }
          const avg = sum / (this.analyserData.length * 255);
          this.cb.onWaveform?.(new Uint8Array(this.analyserData), Math.min(1, avg * 1.8));
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  async stop() {
    if (this.state === "idle" || this.state === "stopping") {
      return { durationSec: Math.round(this.getElapsedSeconds()), audioBlobUrl: null };
    }

    if (this.state === "recording" && this.segmentStartedAt > 0) {
      this.accumulatedMs += Date.now() - this.segmentStartedAt;
      this.segmentStartedAt = 0;
    }
    this.state = "stopping";
    const durationSec = Math.max(0, Math.round(this.accumulatedMs / 1000));

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "stop_recording", duration: durationSec }));
      await new Promise((r) => setTimeout(r, 350));
    }

    const audioBlobUrl = await this.finalizeMediaRecorder();
    await this.cleanup();
    return { durationSec, audioBlobUrl };
  }

  async finalizeMediaRecorder() {
    if (!this.mediaRecorder || this.mediaRecorder.state === "inactive") {
      return null;
    }
    return new Promise((resolve) => {
      const recorder = this.mediaRecorder;
      recorder.onstop = () => {
        if (this.recordedChunks.length > 0) {
          const blob = new Blob(this.recordedChunks, {
            type: recorder.mimeType || "audio/webm",
          });
          resolve(URL.createObjectURL(blob));
        } else {
          resolve(null);
        }
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });
  }

  releaseStreams() {
    if (this.micStream) {
      for (const t of this.micStream.getTracks()) t.stop();
      this.micStream = null;
    }
    if (this.tabStream) {
      for (const t of this.tabStream.getTracks()) t.stop();
      this.tabStream = null;
    }
  }

  async cleanup() {
    this.state = "idle";
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // Ignore
      }
      this.processor = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000);
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.releaseStreams();
    if (this.audioCtx) {
      try {
        await this.audioCtx.close();
      } catch {
        // Ignore
      }
      this.audioCtx = null;
    }
    this.mediaRecorder = null;
    this.mixedDestination = null;
    this.analyser = null;
  }
}
