# Vinxa Web — Testing, Latency Measurement & Demo Guide

## 1. Automated Backend Verification

Run the automated test suite (covers PostgreSQL migrations, REST lifecycle, Zod validation, cryptographic share token creation/revocation, read-only DTO sanitization, and WebSocket control/error protocol):

```bash
npm test
```

## 2. Manual QA Checklist (Desktop Chrome & Microsoft Edge)

### Audio Capture
- [ ] **Microphone mode**: Grant mic permission -> confirm `micStatus: granted`, live waveform animates, pause freezes waveform & timer, resume continues timer, stop releases browser mic indicator icon.
- [ ] **Microphone denied**: Block mic permission -> confirm actionable error banner without app crash.
- [ ] **Browser Tab mode**: Share a tab with audio checked -> confirm `tabStatus: sharing` and live transcript updates from tab audio.
- [ ] **Browser Tab missing audio**: Share a tab *without* "Also share tab audio" -> confirm clear warning `No audio track found in the shared tab` and clean stream release.
- [ ] **Stop sharing from Chrome bar**: Click browser's native "Stop sharing" -> confirm Vinxa Web detects `ended`, stops recording cleanly, and navigates to Notes.

### Real-Time Transcription & Latency
- [ ] Verify partial transcripts (`transcript_partial`) update in place and are replaced cleanly by finalized segments (`transcript_final`) without duplication.
- [ ] Verify Speaker 1 / Speaker 2 diarization labels and `HH:MM:SS` timestamps appear on every segment.
- [ ] Check the **STT & Latency** telemetry card during live speech (`latencyMs` measures time from latest audio chunk receipt on server to STT result emission, plus WebSocket RTT).

### AI Notes & Sharing
- [ ] Stop recording -> confirm AI Summary, Key Discussion Points, Decisions, and Action Items render on `/meetings/:id/notes`.
- [ ] Rename a speaker in **Speaker Information** -> confirm transcript updates immediately.
- [ ] Generate a Shareable Link -> open `/shared/:token` in an Incognito window -> verify read-only view has no edit buttons and exposes no internal IDs.
- [ ] Revoke link -> refresh Incognito window -> verify `This sharing link has been revoked` error state.

---

## 3. Hackathon Live Demo Script (2-Person Conversation)

1. Open `http://localhost:5173` in Google Chrome.
2. Click **Get Started** -> enter title `"Q4 Product Launch Sync"` -> select **Microphone** -> click **Start Recording**.
3. **Speaker 1**: *"We need to complete the frontend by Friday so QA can start testing."*
4. **Speaker 2**: *"I will handle backend API integration and deploy the PostgreSQL schema tomorrow."*
5. **Speaker 1**: *"Agreed, we will use React with Vite for the frontend and finalize the release checklist on Wednesday."*
6. Point out live speaker labels, timestamps, waveform, and latency badge (`< 2s`).
7. Click **Stop Recording** -> show generated **AI Summary**, **Decisions**, and **Action Items**.
8. Click **Create Shareable Link** -> **Copy Link** -> open in a new tab/Incognito window to demonstrate public read-only notes.
