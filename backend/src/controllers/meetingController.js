import { z } from "zod";
import {
  addTranscriptSegment,
  createMeeting,
  createParticipantSpeaker,
  deleteMeeting,
  getMeetingById,
  getMeetingSummary,
  getMeetingTranscript,
  getRecentMeetingsContextForQa,
  listMeetings,
  mergeSpeakers,
  reassignTranscriptSpeaker,
  renameSpeaker,
  saveMeetingIntelligence,
  startMeetingRecording,
  stopMeetingRecording,
  toggleTranscriptHighlight,
  updateActionItemStatus,
  updateMeeting,
} from "../database/meetingRepository.js";
import { answerQuestionAcrossMeetings, generateMeetingIntelligence } from "../services/aiService.js";
import { asyncHandler, NotFoundError } from "../utils/errors.js";
import { broadcastToMeeting } from "../websocket/wsServer.js";

export const createMeetingSchema = z.object({
  title: z.string().trim().min(1, "Meeting title is required").max(255),
  audioSource: z.enum(["microphone", "browser_tab", "both"]).default("microphone"),
  language: z.string().trim().min(2).max(16).default("en-US"),
});

export const updateMeetingSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  audioSource: z.enum(["microphone", "browser_tab", "both"]).optional(),
  language: z.string().trim().min(2).max(16).optional(),
  recordingStatus: z
    .enum(["idle", "recording", "paused", "stopped", "completed", "error"])
    .optional(),
  duration: z.number().min(0).optional(),
});

export const startRecordingSchema = z.object({
  audioSource: z.enum(["microphone", "browser_tab", "both"]).optional(),
  language: z.string().trim().min(2).max(16).optional(),
});

export const stopRecordingSchema = z.object({
  duration: z.number().min(0).optional(),
});

export const addTranscriptSchema = z.object({
  speakerLabel: z.string().trim().min(1).max(64).default("Speaker 1"),
  displayName: z.string().trim().max(128).optional(),
  identificationMethod: z
    .enum(["unknown", "diarization", "manual_mapping", "platform_identity", "visual_ocr"])
    .optional(),
  text: z.string().trim().min(1, "Transcript text is required"),
  startTime: z.number().min(0).default(0),
  endTime: z.number().min(0).default(0),
  isFinal: z.boolean().default(true),
  isHighlighted: z.boolean().default(false),
  confidence: z.number().min(0).max(1).nullable().optional(),
});

export const renameSpeakerSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(128),
});

export const createSpeakerSchema = z.object({
  displayName: z.string().trim().min(1, "Participant name is required").max(128),
  speakerLabel: z.string().trim().max(64).optional(),
  identificationMethod: z
    .enum(["unknown", "diarization", "manual_mapping", "platform_identity", "visual_ocr"])
    .default("manual_mapping"),
});

export const mergeSpeakersSchema = z.object({
  sourceSpeakerId: z.string().uuid(),
  targetSpeakerId: z.string().uuid(),
});

export const reassignSegmentSpeakerSchema = z.object({
  targetSpeakerId: z.string().uuid(),
});

export const updateActionItemSchema = z.object({
  status: z.enum(["pending", "in_progress", "completed"]),
});

export const askMeetingsSchema = z.object({
  question: z.string().trim().min(2, "Please enter a question").max(1000),
});

export const listMeetingsHandler = asyncHandler(async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search : "";
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "50", 10) || 50));
  const offset = Math.max(0, parseInt(req.query.offset || "0", 10) || 0);
  const data = await listMeetings({ ownerId: req.user.id, search, limit, offset });
  res.json(data);
});

export const createMeetingHandler = asyncHandler(async (req, res) => {
  const meeting = await createMeeting({ ...req.body, ownerId: req.user.id });
  res.status(201).json({ meeting });
});

export const getMeetingHandler = asyncHandler(async (req, res) => {
  const meeting = await getMeetingById(req.params.id);
  res.json({ meeting });
});

export const updateMeetingHandler = asyncHandler(async (req, res) => {
  const meeting = await updateMeeting(req.params.id, req.body);
  res.json({ meeting });
});

export const deleteMeetingHandler = asyncHandler(async (req, res) => {
  const result = await deleteMeeting(req.params.id);
  res.json(result);
});

export const startRecordingHandler = asyncHandler(async (req, res) => {
  const meeting = await startMeetingRecording(req.params.id, req.body);
  res.json({ meeting });
});

export const stopRecordingHandler = asyncHandler(async (req, res) => {
  const meeting = await stopMeetingRecording(req.params.id, req.body);
  res.json({ meeting });
});

export const getTranscriptHandler = asyncHandler(async (req, res) => {
  const transcript = await getMeetingTranscript(req.params.id);
  res.json(transcript);
});

export const addTranscriptSegmentHandler = asyncHandler(async (req, res) => {
  const segment = await addTranscriptSegment({
    meetingId: req.params.id,
    ...req.body,
  });
  res.status(201).json({ segment });
});

export const toggleHighlightHandler = asyncHandler(async (req, res) => {
  const result = await toggleTranscriptHighlight(req.params.id, req.params.segmentId);
  res.json(result);
});

export const renameSpeakerHandler = asyncHandler(async (req, res) => {
  const speaker = await renameSpeaker(req.params.id, req.params.speakerId, req.body.displayName);
  broadcastToMeeting(req.params.id, { type: "speaker_updated", speaker });
  res.json({ speaker });
});

export const createSpeakerHandler = asyncHandler(async (req, res) => {
  const speaker = await createParticipantSpeaker(req.params.id, req.body);
  broadcastToMeeting(req.params.id, { type: "speaker_detected", speaker });
  res.status(201).json({ speaker });
});

export const mergeSpeakersHandler = asyncHandler(async (req, res) => {
  const result = await mergeSpeakers(
    req.params.id,
    req.body.sourceSpeakerId,
    req.body.targetSpeakerId
  );
  broadcastToMeeting(req.params.id, { type: "speakers_merged", ...result });
  res.json(result);
});

export const reassignSegmentSpeakerHandler = asyncHandler(async (req, res) => {
  const segment = await reassignTranscriptSpeaker(
    req.params.id,
    req.params.segmentId,
    req.body.targetSpeakerId
  );
  broadcastToMeeting(req.params.id, { type: "segment_reassigned", segment });
  res.json({ segment });
});

export const summarizeMeetingHandler = asyncHandler(async (req, res) => {
  const meeting = await getMeetingById(req.params.id);
  const intelligence = await generateMeetingIntelligence({
    title: meeting.title,
    language: meeting.language,
    segments: meeting.transcripts,
  });
  const saved = await saveMeetingIntelligence(meeting.id, intelligence);
  res.json({ summary: saved });
});

export const getSummaryHandler = asyncHandler(async (req, res) => {
  const summary = await getMeetingSummary(req.params.id);
  if (!summary) {
    throw new NotFoundError(
      "AI summary has not been generated for this meeting yet.",
      "SUMMARY_NOT_FOUND"
    );
  }
  res.json({ summary });
});

export const updateActionItemHandler = asyncHandler(async (req, res) => {
  const actionItem = await updateActionItemStatus(
    req.params.id,
    req.params.actionId,
    req.body.status
  );
  res.json({ actionItem });
});

export const askMeetingsHandler = asyncHandler(async (req, res) => {
  const context = await getRecentMeetingsContextForQa(req.body.question, req.user.id);
  const result = await answerQuestionAcrossMeetings(req.body.question, context);
  res.json(result);
});
