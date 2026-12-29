import { sessionFromCookie } from "../services/authService.js";
import { getMeetingRow } from "../database/meetingRepository.js";
import { AppError, NotFoundError, asyncHandler } from "../utils/errors.js";
import { env } from "../config/env.js";

export function originAllowed(origin) {
  // Non-browser clients do not send an Origin. Browser requests must match an exact configured origin.
  return !origin || env.corsOrigin.split(",").map((item) => item.trim()).includes(origin);
}

export const requireAuth = asyncHandler(async (req, res, next) => {
  const session = await sessionFromCookie(req.headers.cookie);
  if (!session) throw new AppError("Please sign in to continue.", 401, "AUTH_REQUIRED");
  req.user = session.user;
  res.set("Cache-Control", "no-store");
  next();
});

export async function requireMeetingOwner(id, userId) {
  const meeting = await getMeetingRow(id);
  if (meeting.ownerId !== userId) throw new NotFoundError("Meeting not found.", "MEETING_NOT_FOUND");
  return meeting;
}

export const requireOwnedMeeting = asyncHandler(async (req, _res, next) => {
  await requireMeetingOwner(req.params.id, req.user.id);
  next();
});
