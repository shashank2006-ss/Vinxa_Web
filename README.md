# Vinxa Web

> **Listen. Understand. Summarize. Share.**

**Team:** Binary Brains | **Hackathon:** Escape Velocity 2.0 | **College:** ABES Engineering College, Ghaziabad

Vinxa Web is a zero-install, browser-native AI meeting assistant built for desktop Google Chrome and Microsoft Edge. It records audio from your microphone or a shared browser tab, streams real-time speaker-diarized transcription over WebSockets, generates structured summaries, decisions, and action items with Google Gemini (`gemini-4-hydrogen`), persists everything to PostgreSQL, and creates cryptographically secure, revocable read-only share links. Optional visual speaker identification uses meeting-platform UI cues such as active-speaker indicators and participant nameplates; accuracy can vary with the platform, layout, video quality, and visibility of those cues.

---

## Project Structure

```text
vinxa-web/
├── frontend/                  # React 19 + Vite + Tailwind CSS v4 + React Router
│   ├── src/
│   │   ├── components/        # AudioWaveform, ConfirmDialog, AskMeetingsModal, VinxaLogo
│   │   ├── context/           # ToastContext
│   │   ├── layouts/           # AppLayout
│   │   ├── pages/             # Landing, Dashboard, Recording, LiveTranscript, MeetingNotes, SharedNotes
│   │   ├── services/          # api.js (Axios), audioEngine.js (MediaRecorder + Web Audio + WS)
│   │   ├── utils/             # format.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
├── backend/                   # Node.js + Express.js + WebSocket + @google/genai + pg/PGlite
│   ├── src/
│   │   ├── config/            # env.js & service capability checks
│   │   ├── controllers/       # meetingController.js, shareController.js
│   │   ├── database/          # db.js, migrate.js, meetingRepository.js
│   │   ├── middleware/        # validate.js, errorHandler.js
│   │   ├── routes/            # meetingRoutes.js, shareRoutes.js
│   │   ├── services/          # sttService.js (Deepgram + Gemini Live), aiService.js (Gemini 4 Hydrogen)
│   │   ├── utils/             # errors.js, tokens.js
│   │   ├── websocket/         # wsServer.js
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/
│   │   └── api.test.js
│   └── package.json
├── database/
│   └── migrations/
│       └── 001_init.sql       # Normalized PostgreSQL DDL
├── docs/
│   ├── architecture.md
│   ├── api-documentation.md
│   ├── team-responsibilities.md
│   └── testing-and-demo.md
├── .env.example
├── .gitignore
└── package.json
```

---

## Quick Start

### 1. Prerequisites
- **Node.js** `>= 20.x` (tested on `v25.2.1`)
- **npm** `>= 10.x`
- Desktop **Google Chrome** or **Microsoft Edge**
- Optional external **PostgreSQL** or **Supabase PostgreSQL** URL (by default, Vinxa Web runs the exact same PostgreSQL schema locally via embedded `@electric-sql/pglite` at `database/pgdata/`)

### 2. Install Dependencies

```bash
npm install
npm run install:all
```

### 3. Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

| Variable | Required? | Purpose | Free Tier / Notes |
| :--- | :--- | :--- | :--- |
| `DEEPGRAM_API_KEY` | Recommended for STT | Deepgram Nova-3 Live WebSocket streaming STT with real-time speaker diarization (`diarize=true`) & word timestamps | Check Deepgram for current pricing and credits |
| `GEMINI_API_KEY` | Required for AI Notes (and fallback Live STT) | Powers `gemini-4-hydrogen` meeting summarization, decision/action extraction, Past Meetings Q&A, and secondary `gemini-3.5-transcribe-live` streaming STT | Free tier available via Google AI Studio |
| `DATABASE_URL` | Optional | PostgreSQL / Supabase connection string. Leave blank to use embedded local PostgreSQL (`PGlite`). | Free Supabase project or local Postgres |
| `PORT` | Optional (default `4000`) | Express + WebSocket server port | — |
| `CORS_ORIGIN` | Optional (default `http://localhost:5173`) | Allowed frontend origin | — |
| `PUBLIC_APP_URL` | Optional (default `http://localhost:5173`) | Base URL used when generating public share links | — |

> **Honest Degradation:** Vinxa Web never simulates fake transcripts or hardcodes AI summaries. If `DEEPGRAM_API_KEY` or `GEMINI_API_KEY` is missing, the UI and APIs explicitly report `STT_NOT_CONFIGURED` / `AI_NOT_CONFIGURED` with setup instructions while keeping meeting management, audio capture, waveform telemetry, and database storage functional.

### 4. Run Database Migrations

```bash
npm run db:migrate
```

### 5. Start Development Servers

```bash
npm run dev
```

- **Frontend (Vite):** http://localhost:5173
- **Backend API:** http://localhost:4000/api/health
- **WebSocket:** ws://localhost:4000/ws/transcribe

### 6. Run Tests & Production Build

```bash
npm test
npm run build
```

---

## Accounts & private meetings

Create an account using your email and a password of at least 12 characters. New meetings,
transcripts, speaker edits, summaries, stats, and past-meeting Q&A are scoped to that account.
The server uses salted scrypt password hashes and random, hashed, revocable session tokens
in HttpOnly, SameSite=Strict cookies (Secure in production). WebSocket login and ownership
checks also protect recording and live transcript subscriptions. Existing revocable share URLs
remain available without signing in.

**Upgrading an existing database:** migration `004_auth.sql` retains all existing records.
Old meetings assigned to `default-owner` are deliberately hidden from new accounts; no
public registration can claim them. After backing up the database, an administrator can
assign each verified legacy meeting to the correct registered user by updating its
`owner_id` to that user's UUID in a controlled database operation. Do not bulk-assign data
from multiple people to one account. Previously created public share links retain their original
expiry/revocation state.

This is local account authentication, not email-address verification, password recovery, or
SSO. Add those flows and an edge-level login/request rate limit before a broad public rollout.
The built-in login attempt limit is per server process and source IP.

## Deployment Guide

1. Provision a PostgreSQL database (e.g. Supabase, Neon, or Render PostgreSQL) and set `DATABASE_URL`.
2. Run `npm run db:migrate` against production.
3. Build the frontend (`npm run build`) and serve `frontend/dist/` via Vercel, Netlify, Cloudflare Pages, or an Nginx reverse proxy.
4. Deploy `backend/` (`npm start`) to a Node.js host with WebSocket upgrade support enabled. Set `NODE_ENV=production`, `CORS_ORIGIN` and `PUBLIC_APP_URL` to the exact HTTPS frontend origin (no wildcard).
5. Prefer one HTTPS origin serving the frontend and reverse-proxying `/api` and `/ws` to the backend. Leave `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` empty for this layout. If using separate same-site HTTPS subdomains, set those Vite URLs to the API and WSS origins and allow the frontend's exact origin. Cross-site deployments on unrelated domains are not supported with the Strict cookie policy. Use HTTPS/WSS, not public HTTP.
6. Run `npm test` and `npm run build`. Confirm a new account can create a meeting; verify a second account cannot read or modify it, including over WebSocket; confirm a read-only share link opens anonymously and stops working after revocation.

---

## Documentation

- [System Architecture & STT Evaluation](docs/architecture.md)
- [REST API & WebSocket Contracts](docs/api-documentation.md)
- [Team Responsibilities (5 Members)](docs/team-responsibilities.md)
- [Testing & Hackathon Demo Script](docs/testing-and-demo.md)
