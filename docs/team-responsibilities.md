# Vinxa Web — 5-Member Team Responsibilities & Git Workflow

**Team:** Binary Brains | **College:** ABES Engineering College, Ghaziabad | **Hackathon:** Escape Velocity 2.0

---

## Module Ownership

| Member | Role | Owned Files & Modules | Deliverables |
| :--- | :--- | :--- | :--- |
| **Member 1** | Team Lead, Frontend & Architecture | `frontend/src/App.jsx`, `layouts/AppLayout.jsx`, `pages/LandingPage.jsx`, `DashboardPage.jsx`, `RecordingPage.jsx`, `LiveTranscriptPage.jsx`, `MeetingNotesPage.jsx`, `SharedNotesPage.jsx`, `context/ToastContext.jsx` | Complete integrated React + Vite + Tailwind UI across all 6 routes |
| **Member 2** | Audio Recording Engineer | `frontend/src/services/audioEngine.js`, `components/AudioWaveform.jsx` | Microphone (`getUserMedia`), Browser Tab (`getDisplayMedia` + missing-audio guard), dual-source Web Audio mixing, `MediaRecorder`, live waveform, ordered PCM chunk streaming |
| **Member 3** | Real-Time Speech-to-Text Engineer | `backend/src/services/sttService.js`, `backend/src/websocket/wsServer.js` | Deepgram Nova-2 Live WS + Gemini 3.5 Transcribe Live integration, speaker diarization, word/segment timestamps, partial->final deduplication, latency tracking |
| **Member 4** | AI Engineer | `backend/src/services/aiService.js`, `frontend/src/components/AskMeetingsModal.jsx` | Gemini 4 Hydrogen structured JSON summarization, decisions, action-item extraction (no hallucinated owners/deadlines), Zod validation, long-transcript chunking, Past Meetings Q&A |
| **Member 5** | Backend, Database & Sharing Engineer | `database/migrations/001_init.sql`, `backend/src/database/*`, `backend/src/controllers/*`, `backend/src/routes/*`, `backend/src/app.js`, `backend/tests/api.test.js` | PostgreSQL schema & migrations, Express REST APIs, cryptographic share tokens & revocation, security middleware, automated backend test suite |

---

## Git Branching Workflow

1. Create feature branches off `main`:
   - `feat/frontend-ui` (Member 1)
   - `feat/audio-engine` (Member 2)
   - `feat/realtime-stt` (Member 3)
   - `feat/gemini-intelligence` (Member 4)
   - `feat/backend-db-sharing` (Member 5)
2. Validate against shared API & WebSocket contracts (`docs/api-documentation.md`) before merging.
3. Run `npm test` and `npm run build` prior to every merge into `main`.
