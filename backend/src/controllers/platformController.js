import { z } from "zod";
import {
  buildZoomUrlValidationResponse,
  fetchGoogleMeetParticipants,
  ingestPlatformEvent,
  PLATFORM_CAPABILITIES,
  verifyZoomWebhookSignature,
} from "../services/platformIntegrations/platformRegistry.js";
import { asyncHandler, ValidationError } from "../utils/errors.js";
import { broadcastToMeeting } from "../websocket/wsServer.js";

const googleMeetSyncSchema = z.object({
  conferenceRecordName: z.string().trim().min(1),
  accessToken: z.string().trim().min(1),
});

export const getPlatformCapabilitiesHandler = asyncHandler(async (_req, res) => {
  res.json({ platforms: Object.values(PLATFORM_CAPABILITIES) });
});

export const ingestPlatformEventHandler = asyncHandler(async (req, res) => {
  const { id, platform } = req.params;
  const result = await ingestPlatformEvent({
    meetingId: id,
    platform,
    payload: req.body,
  });

  if (result.type === "transcript_segment") {
    broadcastToMeeting(id, {
      type: "transcript_final",
      segmentId: result.segment.id,
      ...result.segment,
      latencyMs: 0,
    });
  } else if (result.type === "roster_imported") {
    for (const sp of result.speakers) {
      broadcastToMeeting(id, {
        type: "speaker_detected",
        speaker: sp,
      });
    }
  }

  res.status(201).json(result);
});

export const syncGoogleMeetRosterHandler = asyncHandler(async (req, res) => {
  const { conferenceRecordName, accessToken } = googleMeetSyncSchema.parse(req.body);
  const participants = await fetchGoogleMeetParticipants({
    conferenceRecordName,
    accessToken,
  });
  if (participants.length === 0) {
    return res.json({ type: "roster_imported", speakers: [] });
  }
  const result = await ingestPlatformEvent({
    meetingId: req.params.id,
    platform: "google_meet",
    payload: { participants },
  });
  return res.json(result);
});

export const zoomWebhookHandler = asyncHandler(async (req, res) => {
  const event = req.body?.event;
  const secretToken = process.env.ZOOM_WEBHOOK_SECRET_TOKEN?.trim();

  if (event === "endpoint.url_validation") {
    const plainToken = req.body?.payload?.plainToken;
    if (!plainToken || !secretToken) {
      throw new ValidationError("Zoom plainToken and ZOOM_WEBHOOK_SECRET_TOKEN are required.");
    }
    return res.json(buildZoomUrlValidationResponse(plainToken, secretToken));
  }

  if (secretToken) {
    const sig = req.headers["x-zm-signature"];
    const ts = req.headers["x-zm-request-timestamp"];
    const raw = JSON.stringify(req.body);
    if (!verifyZoomWebhookSignature(raw, ts, sig, secretToken)) {
      return res.status(401).json({ error: "Invalid Zoom webhook signature" });
    }
  }

  // Acknowledge RTMS lifecycle events (meeting.rtms_started / meeting.rtms_stopped)
  return res.status(200).json({ received: true, event: event || "unknown" });
});
