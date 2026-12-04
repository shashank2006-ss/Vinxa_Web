# Vinxa Web — System Architecture & Technical Design

**Team:** Binary Brains | **Hackathon:** Escape Velocity 2.0 | **College:** ABES Engineering College, Ghaziabad

---

## 1. High-Level Architecture

Vinxa Web uses a decoupled monorepo architecture:

- **Frontend (`frontend/`)**: React 19 + Vite + Tailwind CSS v4 + React Router + Axios + Web Audio API + MediaRecorder + WebSocket client.
- **Backend (`backend/`)**: Node.js + Express.js REST API + `ws` WebSocket audio/transcript relay + `@google/genai` AI intelligence engine + PostgreSQL persistence (`pg` / embedded PGlite).
- **Database (`database/migrations/`)**: Normalized PostgreSQL schema with foreign-key cascading and indexed retrieval.

```
[Browser: Chrome / Edge]
  ├── getUserMedia() / getDisplayMedia()
  ├── Web Audio API (MixBus -> AnalyserNode waveform + 16kHz PCM Int16 downsampler)
  ├── MediaRecorder (250ms WebM/Opus chunks for local playback)
  ├── WebSocket (/ws/transcribe) ── binary [seq, elapsedSec, PCM] ──▶ [Express + WS Server]
  │                                ◀─ JSON partial/final/speaker/err ──      │
  │                                                                          ├──▶ [Deepgram Nova-2 Live WS] (Primary STT)
  │                                                                          ├──▶ [Gemini 3.5 Transcribe Live] (Secondary STT)
  │                                                                          └──▶ [PostgreSQL / PGlite] (transcripts, speakers)
  └── REST API (/api/*) ───────────────────────────────────────────────▶ [Express REST Controllers]
                                                                             ├──▶ [Gemini 4 Hydrogen] (Summary, Decisions, Actions, Q&A)
                                                                             └──▶ [PostgreSQL / PGlite] (meetings, summaries, share_links)
```

---

## 2. Streaming Speech-to-Text Evaluation & Selection

| Provider | Streaming Latency | Speaker Diarization | Interim + Final | Free Tier / Pricing | Decision |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Deepgram Nova-2 Live WS** | ~250–600 ms | Native real-time (`diarize=true`) | Yes | $200 free credit (~45,000 mins), ~$0.0043/min | **Primary STT** |
| **Gemini 3.5 Transcribe Live** | ~300–700 ms | Unary only (`gemini-3.5-transcribe`), not in Live WS | Yes (`interimInputTranscription` + `inputTranscription`) | Free tier rate-limited; paid per audio token | **Secondary STT** (works with `GEMINI_API_KEY` only) |
| **Google Cloud STT v2** | ~300–800 ms | Streaming diarization supported | Yes | 60 mins/mo free, ~$0.016/min | Alternative (requires GCP service account JSON) |
| **Azure AI Speech** | ~400–900 ms | Real-time conversation transcription | Yes | 5 audio hours/mo free, ~$1/audio hr | Alternative (requires Azure region + key) |

**Latency Optimization (< 2s target):**
1. Audio is captured via Web Audio API and flushed in **~180ms Int16 PCM 16kHz** binary frames (avoiding base64 inflation on the primary client->server hop).
2. Each binary frame carries a 12-byte header `[uint32 seq, float64 elapsedSec]` so chunks are strictly ordered and deduplicated without database writes during streaming.
3. Deepgram is configured with `endpointing=300` and `interim_results=true`.
4. The server computes `latencyMs` per frame and emits periodic `ping`/`pong` RTT metrics to the UI.

---

## 3. AI Meeting Intelligence (`gemini-4-hydrogen`)

- Uses the official `@google/genai` SDK (`interactions.create`) with `response_format` JSON schema enforcement and server-side **Zod** validation (`MeetingIntelligenceSchema`).
- Explicitly instructs the model **never to invent assignees or deadlines** (`null` when unmentioned).
- **Long Transcript Handling**: Transcripts exceeding 24,000 characters are chunked along speaker-turn boundaries (18,000 chars with 2-turn overlap), analyzed per chunk, and merged in a synthesis pass.

---

## 4. Database Schema (Normalized PostgreSQL)

Tables defined in `database/migrations/001_init.sql`:
- `meetings` — Core metadata, `audio_source`, `language`, `recording_status`, `duration`
- `speakers` — Per-meeting speaker labels (`Speaker 1`, `Speaker 2`) and user-assigned `display_name`
- `transcripts` — Timestamped (`start_time`, `end_time`), speaker-attributed segments + `is_highlighted`
- `summaries` — AI `summary`, `key_points` (`JSONB`), `decisions` (`JSONB`), `provider`, `model`
- `action_items` — `task`, `assignee`, `deadline`, `status` (`pending | in_progress | completed`)
- `share_links` — Cryptographic SHA-256 `token_hash`, `is_active`, `expires_at` (raw token is never persisted)

When `DATABASE_URL` is omitted, Vinxa Web automatically runs the exact same PostgreSQL SQL migrations against embedded `@electric-sql/pglite` stored at `database/pgdata/`. Setting `DATABASE_URL` seamlessly switches to external PostgreSQL or Supabase PostgreSQL.
