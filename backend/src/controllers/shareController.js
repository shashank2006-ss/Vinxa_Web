import { z } from "zod";
import { env } from "../config/env.js";
import {
  createShareLink,
  getSharedMeetingByTokenHash,
  revokeShareLinks,
} from "../database/meetingRepository.js";
import { asyncHandler, ValidationError } from "../utils/errors.js";
import { generateShareToken, hashShareToken } from "../utils/tokens.js";

export const createShareSchema = z.object({
  expiresInHours: z.number().min(1).max(8760).optional(),
});

export const createShareHandler = asyncHandler(async (req, res) => {
  const rawToken = generateShareToken();
  const tokenHash = hashShareToken(rawToken);
  const expiresAt = req.body.expiresInHours
    ? new Date(Date.now() + req.body.expiresInHours * 3600 * 1000).toISOString()
    : null;

  const link = await createShareLink(req.params.id, { tokenHash, expiresAt });
  const baseUrl = env.publicAppUrl.replace(/\/+$/, "");

  res.status(201).json({
    token: rawToken,
    shareUrl: `${baseUrl}/shared/${rawToken}`,
    isActive: link.is_active,
    createdAt: link.created_at,
    expiresAt: link.expires_at,
  });
});

export const revokeShareHandler = asyncHandler(async (req, res) => {
  const result = await revokeShareLinks(req.params.id);
  res.json({
    revoked: true,
    revokedCount: result.revokedCount,
  });
});

export const getSharedMeetingHandler = asyncHandler(async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (token.length < 12) {
    throw new ValidationError("Invalid sharing token format.");
  }
  const tokenHash = hashShareToken(token);
  const sharedMeeting = await getSharedMeetingByTokenHash(tokenHash);
  res.set("Cache-Control", "no-store").json({ meeting: sharedMeeting });
});
