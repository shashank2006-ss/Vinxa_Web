# Browser-Based Automatic Speaker Identification (CV + OCR)

## 1. Overview

Vinxa Web identifies the visible active speaker directly inside desktop Chrome or Microsoft Edge—**without browser extensions, native software installs, or meeting platform API keys**—by combining:

1. **Tab Capture (`getDisplayMedia`)**: Captures both audio and video tracks from the user-selected Zoom, Google Meet, or Microsoft Teams browser tab.
2. **Web Worker Computer Vision (`speakerVisionWorker.js` + `platformAdapters.js`)**: Samples frames at a configurable rate (`1–4 FPS`, default `2 FPS`), segments active-speaker borders using HSV color profiles + frame differencing, and crops nameplate ROIs.
3. **Off-Thread Browser OCR (`ocrService.js` via `tesseract.js`)**: Upscales and contrast-normalizes nameplate pills and extracts participant names inside Tesseract's Web Worker, caching results per tile in a Participant Registry.
4. **Temporal Timestamp Synchronization (`speakerSyncEngine.js` & `wsServer.js`)**: Matches transcript segment `[startTime, endTime]` windows against the visual speaker timeline (`visual_speaker_observation`) with confidence scoring and uncertainty guards.

---

## 2. Platform Visual Adapters

| Platform | Active-Speaker Visual Signal | Nameplate ROI | Notes / Limitations |
| :--- | :--- | :--- | :--- |
| **Zoom (Browser)** | Bright green / yellow-green rectangular border (`H: 45–155°`) | Bottom-left tile pill | Reliable in Gallery View; Spotlight/Screen-Share may collapse tiles. |
| **Google Meet** | Google Blue outline (`H: 195–232°`) + top-right audio wave badge | Bottom-left overlay | Works in Tile/Grid view; auto-hide UI or pinned full-screen may hide names. |
| **Microsoft Teams (Browser)** | Purple/indigo tile outline (`H: 230–278°`) | Bottom-left dark pill | Works in Together/Gallery mode; dark-theme borders can appear thinner on low-res shares. |
| **Generic / Fallback** | Multi-hue border scan + corner activity differencing | Bottom-left heuristic | Falls back to `"Speaker uncertain"` or Deepgram audio diarization when unclear. |

---

## 3. Accuracy & Privacy Safeguards

- **No Cross-Tab DOM Access**: Only reads pixels from the user-approved `getDisplayMedia()` video stream.
- **No Fabricated Names**: If no active border is detected, OCR confidence is below threshold (`< 0.45`), a screen-share hides participant tiles, or **multiple speakers are highlighted simultaneously**, Vinxa Web reports **`Speaker uncertain`** (or falls back to secondary audio diarization `Speaker 1` / `Speaker 2`) rather than guessing.
- **Last Highlighted != Current Speaker**: Each sampled frame resets inactive registry flags and records explicit timestamps so a stale highlight never persists after speech stops.
- **Provenance Tracking**: Segments attributed via CV + OCR are tagged `identification_method: "visual_ocr"` with their confidence score, clearly distinct from `"platform_identity"`, `"manual_mapping"`, `"diarization"`, and `"unknown"`.

---

## 4. Dependencies & Setup

- Frontend dependency added: `tesseract.js` (`frontend/package.json`).
- Database migration added: `database/migrations/003_visual_speaker_id.sql` (adds `'visual_ocr'` to `identification_method` checks).
- Run tests:
  ```bash
  node --test frontend/tests/visualSpeaker.test.js
  npm test
  npm run build
  ```
