import { Router } from "express";
import {
  addTranscriptSchema,
  addTranscriptSegmentHandler,
  askMeetingsHandler,
  askMeetingsSchema,
  createMeetingHandler,
  createMeetingSchema,
  createSpeakerHandler,
  createSpeakerSchema,
  deleteMeetingHandler,
  getMeetingHandler,
  getSummaryHandler,
  getTranscriptHandler,
  listMeetingsHandler,
  mergeSpeakersHandler,
  mergeSpeakersSchema,
  reassignSegmentSpeakerHandler,
  reassignSegmentSpeakerSchema,
  renameSpeakerHandler,
  renameSpeakerSchema,
  startRecordingHandler,
  startRecordingSchema,
  stopRecordingHandler,
  stopRecordingSchema,
  summarizeMeetingHandler,
  toggleHighlightHandler,
  updateActionItemHandler,
  updateActionItemSchema,
  updateMeetingHandler,
  updateMeetingSchema,
} from "../controllers/meetingController.js";
import {
  ingestPlatformEventHandler,
  syncGoogleMeetRosterHandler,
} from "../controllers/platformController.js";
import { createShareHandler, createShareSchema, revokeShareHandler } from "../controllers/shareController.js";
import { validateBody, validateUuidParam } from "../middleware/validate.js";

import { requireOwnedMeeting } from "../middleware/auth.js";

const router = Router();
router.param("id", (req, res, next) => validateUuidParam("id")(req, res, (err) => err ? next(err) : requireOwnedMeeting(req, res, next)));

router.get("/", listMeetingsHandler);
router.post("/", validateBody(createMeetingSchema), createMeetingHandler);
router.post("/ask", validateBody(askMeetingsSchema), askMeetingsHandler);

router.get("/:id", validateUuidParam("id"), getMeetingHandler);
router.patch("/:id", validateUuidParam("id"), validateBody(updateMeetingSchema), updateMeetingHandler);
router.delete("/:id", validateUuidParam("id"), deleteMeetingHandler);

router.post(
  "/:id/start",
  validateUuidParam("id"),
  validateBody(startRecordingSchema),
  startRecordingHandler
);
router.post(
  "/:id/stop",
  validateUuidParam("id"),
  validateBody(stopRecordingSchema),
  stopRecordingHandler
);

router.get("/:id/transcript", validateUuidParam("id"), getTranscriptHandler);
router.post(
  "/:id/transcript",
  validateUuidParam("id"),
  validateBody(addTranscriptSchema),
  addTranscriptSegmentHandler
);
router.patch(
  "/:id/transcript/:segmentId/highlight",
  validateUuidParam("id"),
  validateUuidParam("segmentId"),
  toggleHighlightHandler
);
router.patch(
  "/:id/transcript/:segmentId/speaker",
  validateUuidParam("id"),
  validateUuidParam("segmentId"),
  validateBody(reassignSegmentSpeakerSchema),
  reassignSegmentSpeakerHandler
);

router.post(
  "/:id/speakers",
  validateUuidParam("id"),
  validateBody(createSpeakerSchema),
  createSpeakerHandler
);
router.post(
  "/:id/speakers/merge",
  validateUuidParam("id"),
  validateBody(mergeSpeakersSchema),
  mergeSpeakersHandler
);
router.patch(
  "/:id/speakers/:speakerId",
  validateUuidParam("id"),
  validateUuidParam("speakerId"),
  validateBody(renameSpeakerSchema),
  renameSpeakerHandler
);

router.post(
  "/:id/platforms/:platform/ingest",
  validateUuidParam("id"),
  ingestPlatformEventHandler
);
router.post(
  "/:id/platforms/google-meet/sync-roster",
  validateUuidParam("id"),
  syncGoogleMeetRosterHandler
);

router.post("/:id/summarize", validateUuidParam("id"), summarizeMeetingHandler);
router.get("/:id/summary", validateUuidParam("id"), getSummaryHandler);

router.patch(
  "/:id/action-items/:actionId",
  validateUuidParam("id"),
  validateUuidParam("actionId"),
  validateBody(updateActionItemSchema),
  updateActionItemHandler
);

router.post(
  "/:id/share",
  validateUuidParam("id"),
  validateBody(createShareSchema),
  createShareHandler
);
router.delete("/:id/share", validateUuidParam("id"), revokeShareHandler);

export default router;
