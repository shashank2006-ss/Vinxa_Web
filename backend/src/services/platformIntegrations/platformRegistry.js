import crypto from "node:crypto";
import { z } from "zod";
import {
  addTranscriptSegment,
  createParticipantSpeaker,
  getMeetingRow,
} from "../../database/meetingRepository.js";
import { ValidationError } from "../../utils/errors.js";

/**
 * Extensible Platform Capability Matrix
 * Accurately distinguishes mixed browser audio from platform-level participant identity.
 */
export const PLATFORM_CAPABILITIES = {
  browser_audio: {
    id: "browser_audio",
    name: "Browser Tab & Microphone (Web Audio)",
    supportsPerParticipantAudio: false,
    supportsParticipantRoster: false,
    supportsVerifiedIdentity: false,
    defaultIdentificationMethod: "diarization",
    notes:
      "Browser tab capture (getDisplayMedia) provides a mixed audio stream with no participant names or separate user tracks. Uses voice diarization (Speaker 1, Speaker 2) + manual name mapping.",
  },
  zoom_rtms: {
    id: "zoom_rtms",
    name: "Zoom Realtime Media Streams (RTMS)",
    supportsPerParticipantAudio: true,
    supportsParticipantRoster: true,
    supportsVerifiedIdentity: true,
    defaultIdentificationMethod: "platform_identity",
    notes:
      "Zoom RTMS delivers per-participant PCM audio and transcript packets (msg_type: 15) tagged with verified user_id and user_name over WebSocket without an in-meeting bot.",
  },
  google_meet: {
    id: "google_meet",
    name: "Google Meet REST API v2",
    supportsPerParticipantAudio: false,
    supportsParticipantRoster: true,
    supportsVerifiedIdentity: false,
    defaultIdentificationMethod: "diarization",
    notes:
      "Google Meet Media API (Developer Preview) is deprecated and shuts down Jan 15, 2027. Google Meet REST API v2 provides verified participant rosters (conferenceRecords.participants) for roster-assisted speaker mapping alongside browser diarization.",
  },
  ms_teams: {
    id: "ms_teams",
    name: "Microsoft Teams Graph & Media Bot",
    supportsPerParticipantAudio: true,
    supportsParticipantRoster: true,
    supportsVerifiedIdentity: true,
    defaultIdentificationMethod: "platform_identity",
    notes:
      "Teams Graph Communications Calls Media SDK (.NET AudioSocket) correlates ParticipantCollection + Active Speaker events (and Graph /onlineMeetings/transcripts) to emit verified participant attribution.",
  },
};

const zoomRtmsPacketSchema = z.object({
  user_id: z.union([z.string(), z.number()]),
  user_name: z.string().trim().min(1),
  text: z.string().trim().min(1),
  start_time: z.number().min(0).optional(),
  end_time: z.number().min(0).optional(),
  timestamp: z.number().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});

const msTeamsEventSchema = z.object({
  participant_id: z.string().trim().min(1),
  display_name: z.string().trim().min(1),
  text: z.string().trim().min(1),
  start_time: z.number().min(0).optional(),
  end_time: z.number().min(0).optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});

const rosterImportSchema = z.object({
  participants: z
    .array(
      z.object({
        platform_participant_id: z.string().trim().optional(),
        display_name: z.string().trim().min(1),
      })
    )
    .min(1),
});

export function verifyZoomWebhookSignature(rawBody, timestamp, signatureHeader, secretToken) {
  if (!secretToken || !timestamp || !signatureHeader) return false;
  const message = `v0:${timestamp}:${rawBody}`;
  const hash = crypto.createHmac("sha256", secretToken).update(message).digest("hex");
  const expected = `v0=${hash}`;
  if (expected.length !== signatureHeader.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
}

export function buildZoomUrlValidationResponse(plainToken, secretToken) {
  const encryptedToken = crypto
    .createHmac("sha256", secretToken)
    .update(plainToken)
    .digest("hex");
  return { plainToken, encryptedToken };
}

/**
 * Ingest verified platform transcript packets or participant rosters into a Vinxa meeting.
 */
export async function ingestPlatformEvent({ meetingId, platform, payload, meetingStartedAt }) {
  const meeting = await getMeetingRow(meetingId);
  const originMs = meeting.startedAt
    ? new Date(meeting.startedAt).getTime()
    : meetingStartedAt || Date.now();

  if (platform === "zoom_rtms") {
    const rawContent = payload?.content ?? payload;
    const packet = zoomRtmsPacketSchema.parse(rawContent);
    const startSec =
      packet.start_time ??
      (packet.timestamp ? Math.max(0, (packet.timestamp - originMs) / 1000) : 0);
    const endSec = packet.end_time ?? startSec;

    const segment = await addTranscriptSegment({
      meetingId,
      speakerLabel: `zoom:${packet.user_id}`,
      displayName: packet.user_name,
      identificationMethod: "platform_identity",
      platformParticipantId: String(packet.user_id),
      platformSource: "zoom_rtms",
      isVerified: true,
      text: packet.text,
      startTime: startSec,
      endTime: endSec,
      isFinal: true,
      confidence: packet.confidence ?? 0.99,
    });

    return { type: "transcript_segment", segment };
  }

  if (platform === "ms_teams") {
    const ev = msTeamsEventSchema.parse(payload);
    const startSec = ev.start_time ?? 0;
    const endSec = ev.end_time ?? startSec;

    const segment = await addTranscriptSegment({
      meetingId,
      speakerLabel: `teams:${ev.participant_id}`,
      displayName: ev.display_name,
      identificationMethod: "platform_identity",
      platformParticipantId: ev.participant_id,
      platformSource: "ms_teams",
      isVerified: true,
      text: ev.text,
      startTime: startSec,
      endTime: endSec,
      isFinal: true,
      confidence: ev.confidence ?? 0.98,
    });

    return { type: "transcript_segment", segment };
  }

  if (platform === "google_meet") {
    // Google Meet REST API v2 supplies verified conferenceRecords.participants rosters.
    // Roster entries register named participants so users can map diarized browser speakers cleanly.
    const { participants } = rosterImportSchema.parse(payload);
    const registered = [];
    for (const p of participants) {
      const sp = await createParticipantSpeaker(meetingId, {
        displayName: p.display_name,
        speakerLabel: p.platform_participant_id
          ? `gmeet:${p.platform_participant_id}`
          : undefined,
        identificationMethod: "manual_mapping",
        platformParticipantId: p.platform_participant_id || null,
        platformSource: "google_meet",
        isVerified: false, // Roster is verified, voice mapping remains manual over mixed tab audio
      });
      registered.push(sp);
    }
    return { type: "roster_imported", speakers: registered };
  }

  throw new ValidationError(`Unsupported platform integration "${platform}".`);
}

/**
 * Fetch participants from Google Meet REST API v2 given an OAuth2 access token and conferenceRecordId.
 */
export async function fetchGoogleMeetParticipants({ conferenceRecordName, accessToken }) {
  if (!conferenceRecordName || !accessToken) {
    throw new ValidationError("conferenceRecordName and accessToken are required.");
  }
  const normalized = conferenceRecordName.startsWith("conferenceRecords/")
    ? conferenceRecordName
    : `conferenceRecords/${conferenceRecordName}`;

  const res = await fetch(`https://meet.googleapis.com/v2/${normalized}/participants`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Meet REST API v2 error (${res.status}): ${text}`);
  }
  const data = await res.json();
  const list = Array.isArray(data.participants) ? data.participants : [];
  return list.map((p) => ({
    platform_participant_id: p.name,
    display_name:
      p.signedinUser?.displayName ||
      p.anonymousUser?.displayName ||
      p.phoneUser?.displayName ||
      "Unknown Participant",
  }));
}
