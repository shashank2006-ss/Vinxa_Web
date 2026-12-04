# Vinxa Web — Speaker Identification & Meeting Platform Integration Architecture

## 1. Accuracy Principle: Diarization vs. Verified Identity

Vinxa Web strictly separates **voice diarization** from **verified participant identity**:

| `identification_method` | Meaning | When Used |
| :--- | :--- | :--- |
| `diarization` | Acoustic voice separation only (`Speaker 1`, `Speaker 2`). Does **not** claim real identity. | Mixed browser tab audio (`getDisplayMedia`) or microphone (`getUserMedia`) via Deepgram `diarize=true`. |
| `manual_mapping` | Human user explicitly mapped a diarized voice or reassigned a segment to a participant name. | Speaker Management UI rename / merge / segment reassignment, or roster-assisted mapping. |
| `platform_identity` | Cryptographically/API-verified participant identity tied to individual speaker streams or active-speaker packets. | Zoom Realtime Media Streams (RTMS), Microsoft Teams Graph Communications Media Bot. |
| `unknown` | Unidentified speaker when diarization cannot separate or confidence/label is absent (`Unknown Speaker`). | Single-channel STT without diarization (e.g. Gemini Live) or unattributed audio. |

> **Important:** Browser tab capture (`getDisplayMedia`) provides a **single mixed audio track**. It never exposes meeting participant names or per-user audio tracks. Vinxa Web never fabricates or guesses a participant's name from voice alone.

---

## 2. Transcript Data Contract

Every transcript segment persisted in PostgreSQL (`transcripts` + `speakers`) and returned over REST/WebSocket exposes:

```json
{
  "transcript_id": "uuid",
  "meeting_id": "uuid",
  "speaker_id": "uuid",
  "speaker_name": "Speaker Alpha",
  "transcript_text": "We need to complete the frontend by Friday.",
  "start_time": 4.0,
  "end_time": 8.2,
  "identification_method": "manual_mapping",
  "confidence": 0.96
}
```

---

## 3. Platform Integration Research & Adapters

Implemented in [`backend/src/services/platformIntegrations/platformRegistry.js`](../backend/src/services/platformIntegrations/platformRegistry.js):

### A. Zoom — Realtime Media Streams (RTMS)
- **Capabilities**: Streams live per-participant audio (PCM) and transcript packets (`msg_type: 15`) over WebSocket without requiring an in-meeting bot.
- **Identity Fields**: Every packet includes `user_id`, `user_name`, `channel_id`, `timestamp`, and `text`.
- **Vinxa Web Integration**:
  - `POST /api/platforms/zoom/webhook` handles Zoom's `endpoint.url_validation` HMAC challenge (`ZOOM_WEBHOOK_SECRET_TOKEN`) and `meeting.rtms_started` / `meeting.rtms_stopped` lifecycle events.
  - `POST /api/meetings/:id/platforms/zoom_rtms/ingest` ingests Zoom RTMS transcript packets, binds `platform_participant_id = user_id`, marks `identification_method = "platform_identity"`, and broadcasts live over WebSocket.

### B. Google Meet — REST API v2 (and Media API Deprecation Notice)
- **Research Findings**: The experimental **Google Meet Media API** (Developer Preview) is closed to new sign-ups and scheduled for permanent shutdown on **January 15, 2027**. The supported GA interface is **Google Meet REST API v2** (`https://meet.googleapis.com/v2`).
- **Capabilities**: `GET /v2/conferenceRecords/{id}/participants` provides verified participant rosters and session metadata (`signedinUser.displayName`, `anonymousUser.displayName`), though not real-time raw per-user audio streams.
- **Vinxa Web Integration**:
  - `POST /api/meetings/:id/platforms/google-meet/sync-roster` fetches `conferenceRecords.participants` using an OAuth2 access token and pre-populates the meeting roster so users can map diarized browser speakers accurately.
  - `POST /api/meetings/:id/platforms/google_meet/ingest` accepts roster payloads directly.

### C. Microsoft Teams — Graph Communications & Media Bot
- **Research Findings**: Real-time per-frame audio (`AudioSocket` in `Microsoft.Graph.Communications.Calls.Media`) requires an application-hosted .NET/C# media bot that correlates `ParticipantCollection` (`GET /communications/calls/{id}/participants`) with **Active Speaker** notifications. Post-call structured transcripts are also accessible via Graph `/onlineMeetings/{id}/transcripts`.
- **Vinxa Web Integration**:
  - `POST /api/meetings/:id/platforms/ms_teams/ingest` provides a clean HTTP bridge for a .NET Teams Media Bot or Graph transcript processor to stream `{ participant_id, display_name, text, start_time, end_time }` into Vinxa Web with `identification_method = "platform_identity"` and live WebSocket fan-out.
