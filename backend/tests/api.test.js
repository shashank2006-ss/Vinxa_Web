import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import WebSocket from "ws";

// Use isolated in-memory PGlite for automated tests
process.env.PGLITE_DATA_DIR = "memory://";
process.env.DATABASE_URL = "";
process.env.DEEPGRAM_API_KEY = "";
process.env.GEMINI_API_KEY = "";

const { createApp } = await import("../src/app.js");
const { attachWebSocketServer, resolveVisualSpeakerForWindow } = await import(
  "../src/websocket/wsServer.js"
);
const { runMigrations, closeDb } = await import("../src/database/db.js");
const {
  addTranscriptSegment,
  saveMeetingIntelligence,
} = await import("../src/database/meetingRepository.js");
const { MeetingIntelligenceSchema, formatTranscriptForPrompt } = await import(
  "../src/services/aiService.js"
);

let server;
let baseUrl;
let wsUrl;

test.before(async () => {
  await runMigrations();
  const app = createApp();
  server = http.createServer(app);
  attachWebSocketServer(server);
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      wsUrl = `ws://127.0.0.1:${addr.port}/ws/transcribe`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDb();
});

test("GET /api/health returns database and capability status", async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "ok");
  assert.equal(body.database.connected, true);
  assert.equal(body.database.engine, "embedded-pglite");
  assert.equal(body.capabilities.stt.ready, false);
  assert.equal(body.capabilities.ai.ready, false);
});

test("Full meeting lifecycle: create, update, start, transcript, speaker rename, summary, share, revoke, delete", async () => {
  // 1. Create meeting
  const createRes = await fetch(`${baseUrl}/api/meetings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Sprint 4 Architecture Review",
      audioSource: "microphone",
      language: "en-US",
    }),
  });
  assert.equal(createRes.status, 201);
  const { meeting } = await createRes.json();
  assert.ok(meeting.id);
  assert.equal(meeting.title, "Sprint 4 Architecture Review");

  // 2. Patch title
  const patchRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Sprint 4 Architecture & API Review" }),
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.meeting.title, "Sprint 4 Architecture & API Review");

  // 3. Start & stop recording
  const startRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audioSource: "browser_tab" }),
  });
  assert.equal(startRes.status, 200);
  const started = await startRes.json();
  assert.equal(started.meeting.recordingStatus, "recording");
  assert.equal(started.meeting.audioSource, "browser_tab");

  // 4. Add transcript segments & highlight
  const seg1 = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Speaker 1",
    text: "We need to complete the frontend by Friday.",
    startTime: 4,
    endTime: 8,
  });
  const seg2 = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Speaker 2",
    text: "I will handle backend API integration.",
    startTime: 9,
    endTime: 13,
  });

  const hlRes = await fetch(
    `${baseUrl}/api/meetings/${meeting.id}/transcript/${seg1.id}/highlight`,
    { method: "PATCH" }
  );
  assert.equal(hlRes.status, 200);
  const hlBody = await hlRes.json();
  assert.equal(hlBody.isHighlighted, true);

  // 5. Rename speaker
  const renameRes = await fetch(
    `${baseUrl}/api/meetings/${meeting.id}/speakers/${seg1.speakerId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Sarthak Tiwari" }),
    }
  );
  assert.equal(renameRes.status, 200);
  const renamed = await renameRes.json();
  assert.equal(renamed.speaker.displayName, "Sarthak Tiwari");

  // 6. Stop recording
  const stopRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/stop`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ duration: 45 }),
  });
  assert.equal(stopRes.status, 200);
  const stopped = await stopRes.json();
  assert.equal(stopped.meeting.recordingStatus, "stopped");
  assert.equal(stopped.meeting.duration, 45);

  // 7. Summarize without GEMINI_API_KEY must return explicit 503 AI_NOT_CONFIGURED (never fake AI!)
  const sumFailRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/summarize`, {
    method: "POST",
  });
  assert.equal(sumFailRes.status, 503);
  const sumFailBody = await sumFailRes.json();
  assert.equal(sumFailBody.code, "AI_NOT_CONFIGURED");

  // 8. Persist validated AI intelligence & verify GET /summary
  await saveMeetingIntelligence(meeting.id, {
    summary: "The team aligned on frontend delivery and backend API integration.",
    keyPoints: ["Frontend development", "Backend API integration"],
    decisions: ["Complete frontend by Friday"],
    actionItems: [
      { task: "Complete frontend", assignee: "Sarthak Tiwari", deadline: "Friday", status: "pending" },
      { task: "Handle backend API integration", assignee: "Speaker 2", deadline: null, status: "pending" },
    ],
    provider: "gemini",
    model: "gemini-4-hydrogen",
  });

  const getSumRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/summary`);
  assert.equal(getSumRes.status, 200);
  const sumData = await getSumRes.json();
  assert.equal(sumData.summary.decisions[0], "Complete frontend by Friday");
  assert.equal(sumData.summary.actionItems.length, 2);

  // 9. Update action item status
  const actionId = sumData.summary.actionItems[0].id;
  const actRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/action-items/${actionId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "completed" }),
  });
  assert.equal(actRes.status, 200);

  // 10. Create share link, verify read-only public DTO strips internal IDs, then revoke
  const shareRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(shareRes.status, 201);
  const shareBody = await shareRes.json();
  assert.ok(shareBody.token.length >= 24);

  const publicRes = await fetch(`${baseUrl}/api/shared/${shareBody.token}`);
  assert.equal(publicRes.status, 200);
  const publicData = await publicRes.json();
  assert.equal(publicData.meeting.title, "Sprint 4 Architecture & API Review");
  assert.equal(publicData.meeting.id, undefined);
  assert.equal(publicData.meeting.ownerId, undefined);
  assert.equal(publicData.meeting.transcripts.length, 2);
  assert.equal(publicData.meeting.transcripts[0].speakerName, "Sarthak Tiwari");

  // Revoke link
  const revokeRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/share`, {
    method: "DELETE",
  });
  assert.equal(revokeRes.status, 200);

  const revokedPublicRes = await fetch(`${baseUrl}/api/shared/${shareBody.token}`);
  assert.equal(revokedPublicRes.status, 404);
  const revokedErr = await revokedPublicRes.json();
  assert.equal(revokedErr.code, "SHARE_REVOKED");

  // 11. Search & list meetings
  const listRes = await fetch(`${baseUrl}/api/meetings?search=Architecture`);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.meetings.length, 1);
  assert.equal(listData.stats.totalDurationSeconds, 45);

  // 12. Delete meeting
  const delRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}`, {
    method: "DELETE",
  });
  assert.equal(delRes.status, 200);

  const afterDelRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}`);
  assert.equal(afterDelRes.status, 404);
});

test("Zod AI schema validation rejects malformed payloads and accepts valid null assignees/deadlines", () => {
  const valid = MeetingIntelligenceSchema.parse({
    summary: "Team synced on testing.",
    key_points: ["Unit tests"],
    decisions: [],
    action_items: [{ task: "Run integration suite", assignee: null, deadline: null, status: "pending" }],
  });
  assert.equal(valid.action_items[0].assignee, null);

  assert.throws(() => {
    MeetingIntelligenceSchema.parse({ summary: "" });
  });
});

test("WebSocket reports connection_status, ping/pong RTT, and STT_NOT_CONFIGURED when keys absent", async () => {
  const createRes = await fetch(`${baseUrl}/api/meetings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "WS Test Meeting" }),
  });
  const { meeting } = await createRes.json();

  const events = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error("WebSocket test timed out"));
    }, 5000);

    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      events.push(msg);

      if (msg.type === "connection_status" && msg.status === "connected") {
        ws.send(JSON.stringify({ type: "ping", clientTs: 12345 }));
      } else if (msg.type === "pong") {
        ws.send(JSON.stringify({ type: "start_recording", meetingId: meeting.id }));
      } else if (msg.type === "recording_started") {
        ws.send(JSON.stringify({ type: "stop_recording", duration: 5 }));
      } else if (msg.type === "recording_stopped") {
        clearTimeout(timeout);
        ws.close();
        resolve();
      }
    });

    ws.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  assert.ok(events.some((e) => e.type === "pong" && e.clientTs === 12345));
  assert.ok(events.some((e) => e.type === "transcription_error" && e.code === "STT_NOT_CONFIGURED"));
  assert.ok(events.some((e) => e.type === "recording_stopped" && e.meetingId === meeting.id));
});

test("Speaker identification: diarization, manual mapping, merge, segment reassign, unknown handling, and platform ingest", async () => {
  const createRes = await fetch(`${baseUrl}/api/meetings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Speaker ID & Platform Test" }),
  });
  const { meeting } = await createRes.json();

  // 1. Add diarized + unknown segments
  const seg1 = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Speaker 1",
    identificationMethod: "diarization",
    text: "We need to complete the frontend by Friday.",
    startTime: 4,
    endTime: 8,
    confidence: 0.94,
  });
  assert.equal(seg1.transcript_id, seg1.id);
  assert.equal(seg1.meeting_id, meeting.id);
  assert.equal(seg1.speaker_name, "Speaker 1");
  assert.equal(seg1.identification_method, "diarization");
  assert.equal(seg1.confidence, 0.94);

  const seg2 = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Speaker 2",
    identificationMethod: "diarization",
    text: "I will handle the backend integration.",
    startTime: 9,
    endTime: 13,
    confidence: 0.91,
  });

  const segUnknown = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Unknown Speaker",
    identificationMethod: "unknown",
    text: "We should complete testing by Saturday.",
    startTime: 15,
    endTime: 19,
  });
  assert.equal(segUnknown.identification_method, "unknown");
  assert.equal(segUnknown.speaker_name, "Unknown Speaker");

  // 2. Manual mapping upgrades identification_method -> manual_mapping
  const mapRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/speakers/${seg1.speakerId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName: "Sarthak Tiwari" }),
  });
  assert.equal(mapRes.status, 200);
  const mapped = await mapRes.json();
  assert.equal(mapped.speaker.identificationMethod, "manual_mapping");

  // 3. Create named participant and reassign unknown segment
  const addSpRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/speakers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName: "Sanket Tyagi" }),
  });
  assert.equal(addSpRes.status, 201);
  const { speaker: sanket } = await addSpRes.json();

  const reassignRes = await fetch(
    `${baseUrl}/api/meetings/${meeting.id}/transcript/${segUnknown.id}/speaker`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetSpeakerId: sanket.id }),
    }
  );
  assert.equal(reassignRes.status, 200);
  const reassigned = await reassignRes.json();
  assert.equal(reassigned.segment.speaker_name, "Sanket Tyagi");
  assert.equal(reassigned.segment.identification_method, "manual_mapping");

  // 4. Duplicate speaker merge
  const segDup = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "Speaker 3",
    identificationMethod: "diarization",
    text: "Also confirming PostgreSQL migrations.",
    startTime: 20,
    endTime: 24,
  });

  const mergeRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/speakers/merge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sourceSpeakerId: segDup.speakerId,
      targetSpeakerId: seg2.speakerId,
    }),
  });
  assert.equal(mergeRes.status, 200);
  const mergeBody = await mergeRes.json();
  assert.equal(mergeBody.movedSegmentsCount, 1);

  // Rename Speaker 2 -> Shashank Singh
  await fetch(`${baseUrl}/api/meetings/${meeting.id}/speakers/${seg2.speakerId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName: "Shashank Singh" }),
  });

  // 5. Platform capabilities & Zoom RTMS / MS Teams / Google Meet ingest
  const capRes = await fetch(`${baseUrl}/api/platforms/capabilities`);
  assert.equal(capRes.status, 200);
  const capBody = await capRes.json();
  assert.ok(capBody.platforms.some((p) => p.id === "zoom_rtms" && p.supportsVerifiedIdentity));
  assert.ok(capBody.platforms.some((p) => p.id === "browser_audio" && !p.supportsVerifiedIdentity));

  const zoomRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/platforms/zoom_rtms/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      msg_type: 15,
      content: {
        user_id: 16778240,
        user_name: "Shubham Kumar",
        text: "Gemini 4 Hydrogen prompt validation is ready.",
        start_time: 26,
        end_time: 30,
      },
    }),
  });
  assert.equal(zoomRes.status, 201);
  const zoomBody = await zoomRes.json();
  assert.equal(zoomBody.segment.identification_method, "platform_identity");
  assert.equal(zoomBody.segment.speaker_name, "Shubham Kumar");

  const meetRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/platforms/google_meet/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participants: [{ display_name: "Suryank Malik", platform_participant_id: "p-suryank" }],
    }),
  });
  assert.equal(meetRes.status, 201);

  // Verify Zoom URL validation challenge
  process.env.ZOOM_WEBHOOK_SECRET_TOKEN = "test-zoom-secret";
  const zoomChallengeRes = await fetch(`${baseUrl}/api/platforms/zoom/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "endpoint.url_validation",
      payload: { plainToken: "abc123plain" },
    }),
  });
  assert.equal(zoomChallengeRes.status, 200);
  const zoomChallenge = await zoomChallengeRes.json();
  assert.equal(zoomChallenge.plainToken, "abc123plain");
  assert.ok(zoomChallenge.encryptedToken.length === 64);

  // Verify transcript preserves all speaker names and AI prompt formatting matches
  const trRes = await fetch(`${baseUrl}/api/meetings/${meeting.id}/transcript`);
  const trData = await trRes.json();
  const promptText = formatTranscriptForPrompt(trData.segments);
  assert.match(promptText, /\[00:04\] Sarthak Tiwari: We need to complete the frontend by Friday\./);
  assert.match(promptText, /\[00:09\] Shashank Singh: I will handle the backend integration\./);
  assert.match(promptText, /\[00:15\] Sanket Tyagi: We should complete testing by Saturday\./);
  assert.match(promptText, /\[00:26\] Shubham Kumar: Gemini 4 Hydrogen prompt validation is ready\./);
});

test("Visual OCR temporal matching resolves speaker windows and flags uncertain/simultaneous cases", async () => {
  const timeline = [
    { timestampSec: 3.5, speakerName: "Sarthak Tiwari", confidence: 0.88, simultaneous: false },
    { timestampSec: 4.0, speakerName: "Sarthak Tiwari", confidence: 0.91, simultaneous: false },
    { timestampSec: 7.5, speakerName: "Speaker uncertain", confidence: 0.35, simultaneous: true },
    { timestampSec: 8.0, speakerName: "Shashank Singh", confidence: 0.86, simultaneous: false },
    { timestampSec: 8.5, speakerName: "Shashank Singh", confidence: 0.89, simultaneous: false },
  ];

  const m1 = resolveVisualSpeakerForWindow(timeline, 4.0, 6.2);
  assert.equal(m1.speakerName, "Sarthak Tiwari");
  assert.equal(m1.identificationMethod, "visual_ocr");
  assert.ok(m1.confidence >= 0.85);

  const mUncertain = resolveVisualSpeakerForWindow(timeline, 7.2, 7.6);
  assert.equal(mUncertain.speakerName, "Speaker uncertain");
  assert.equal(mUncertain.identificationMethod, "unknown");

  const m2 = resolveVisualSpeakerForWindow(timeline, 8.1, 10.5);
  assert.equal(m2.speakerName, "Shashank Singh");
  assert.equal(m2.identificationMethod, "visual_ocr");

  // Verify PostgreSQL migration 003 accepts identification_method = 'visual_ocr'
  const createRes = await fetch(`${baseUrl}/api/meetings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Visual OCR DB Test", audioSource: "browser_tab" }),
  });
  const { meeting } = await createRes.json();
  const seg = await addTranscriptSegment({
    meetingId: meeting.id,
    speakerLabel: "visual:Sarthak Tiwari",
    displayName: "Sarthak Tiwari",
    identificationMethod: "visual_ocr",
    platformSource: "browser_tab_ocr",
    text: "Let's start discussing our architecture.",
    startTime: 4,
    endTime: 6.2,
    confidence: 0.89,
  });
  assert.equal(seg.identification_method, "visual_ocr");
  assert.equal(seg.speaker_name, "Sarthak Tiwari");
});
