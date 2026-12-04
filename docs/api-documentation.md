# Vinxa Web — REST API & WebSocket Contracts

Base URL (Dev): `http://localhost:4000` (proxied via Vite at `/api` and `/ws/transcribe`)

---

## 1. REST Endpoints

### Health & Capabilities
- **`GET /api/health`**
  Returns `{ status, database: { connected, engine }, capabilities: { stt, ai } }`.

### Meetings
- **`POST /api/meetings`**
  Body: `{ "title": "Sprint Sync", "audioSource": "microphone | browser_tab | both", "language": "en-US" }`
  Response (`201`): `{ "meeting": { id, title, createdAt, duration, recordingStatus, audioSource, language } }`

- **`GET /api/meetings?search=&limit=50&offset=0`**
  Response (`200`): `{ "meetings": [...], "stats": { totalMeetings, totalDurationSeconds } }`

- **`GET /api/meetings/:id`**
  Response (`200`): `{ "meeting": { ...meeting, speakers, transcripts, summary, actionItems, shareStatus } }`

- **`PATCH /api/meetings/:id`**
  Body: `{ "title"?: string, "audioSource"?: string, "language"?: string, "recordingStatus"?: string, "duration"?: number }`

- **`DELETE /api/meetings/:id`**
  Cascades deletion across `speakers`, `transcripts`, `summaries`, `action_items`, and `share_links`.

### Recording Session Lifecycle
- **`POST /api/meetings/:id/start`**
  Marks `recording_status = 'recording'` and sets `started_at`.
- **`POST /api/meetings/:id/stop`**
  Body: `{ "duration"?: number }`. Marks `recording_status = 'stopped'` and sets `ended_at`.

### Transcripts & Speakers
- **`GET /api/meetings/:id/transcript`**
  Returns `{ meetingId, speakers, segments }`.
- **`POST /api/meetings/:id/transcript`**
  Appends a finalized transcript segment (`speakerLabel`, `text`, `startTime`, `endTime`).
- **`PATCH /api/meetings/:id/transcript/:segmentId/highlight`**
  Toggles `is_highlighted` on a segment.
- **`PATCH /api/meetings/:id/speakers/:speakerId`**
  Body: `{ "displayName": "Speaker Alpha" }`. Renames a diarized speaker across all segments.

### AI Intelligence
- **`POST /api/meetings/:id/summarize`**
  Processes transcript via `gemini-4-hydrogen`, validates JSON with Zod, saves `summaries` + `action_items`.
  Returns `503 AI_NOT_CONFIGURED` if `GEMINI_API_KEY` is missing, or `400` if transcript is empty.
- **`GET /api/meetings/:id/summary`**
  Retrieves persisted AI summary, key points, decisions, and action items.
- **`PATCH /api/meetings/:id/action-items/:actionId`**
  Body: `{ "status": "pending" | "in_progress" | "completed" }`.
- **`POST /api/meetings/ask`**
  Body: `{ "question": "What did we decide about pricing?" }`
  Returns `{ "answer": "...", "citations": [{ meetingTitle, timestamp, quote }] }`.

### Shareable Read-Only Links
- **`POST /api/meetings/:id/share`**
  Body: `{ "expiresInHours"?: number }`. Generates 24-byte `base64url` token, stores SHA-256 `token_hash`, returns `{ token, shareUrl, isActive, createdAt, expiresAt }`.
- **`DELETE /api/meetings/:id/share`**
  Revokes active share links (`is_active = FALSE`).
- **`GET /api/shared/:token`**
  Public read-only endpoint. Hashes `:token`, verifies `is_active` and `expires_at`, and returns sanitized meeting notes (stripping internal DB IDs and `owner_id`).

---

## 2. WebSocket Protocol (`/ws/transcribe`)

### Client -> Server
- **JSON Control Frames**:
  - `start_recording`: `{ type: "start_recording", meetingId, audioSource, language, offsetSec }`
  - `pause_recording`: `{ type: "pause_recording" }`
  - `resume_recording`: `{ type: "resume_recording" }`
  - `stop_recording`: `{ type: "stop_recording", duration }`
  - `speaker_hint`: `{ type: "speaker_hint", speakerLabel }`
  - `ping`: `{ type: "ping", clientTs }`
- **Binary Audio Frame**:
  - Bytes `0..3`: `uint32LE seq` (monotonic chunk sequence for deduplication)
  - Bytes `4..11`: `float64LE elapsedSec` (meeting timestamp in seconds)
  - Bytes `12..N`: `Int16LE` 16kHz mono PCM audio samples

### Server -> Client
- `connection_status`: `{ type: "connection_status", status, provider?, message }`
- `recording_started`: `{ type: "recording_started", meetingId, provider, startedAt }`
- `transcript_partial`: `{ type: "transcript_partial", segmentId, meetingId, speakerLabel, text, startTime, endTime, isFinal: false, latencyMs }`
- `transcript_final`: `{ type: "transcript_final", replacesPartialId, segmentId, meetingId, speakerId, speakerLabel, speakerName, colorHex, text, startTime, endTime, isFinal: true, latencyMs }`
- `speaker_detected`: `{ type: "speaker_detected", speaker: { id, speakerLabel, displayName, colorHex } }`
- `recording_stopped`: `{ type: "recording_stopped", meetingId, duration, endedAt }`
- `transcription_error`: `{ type: "transcription_error", code, message }`
- `pong`: `{ type: "pong", clientTs, serverTs }`
