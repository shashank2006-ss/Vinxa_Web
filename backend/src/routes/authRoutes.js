import { Router } from "express";
import { z } from "zod";
import { asyncHandler, AppError } from "../utils/errors.js";
import { requireAuth } from "../middleware/auth.js";
import {
  registerUser, loginUser, createSession, setSessionCookie, revokeSession, clearSessionCookie, tokenFromCookie
} from "../services/authService.js";
import { disconnectSession } from "../websocket/wsServer.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

const credentials = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128)
});
const registration = credentials.extend({ password: z.string().min(12).max(128) });

// Bound expensive password checks per source. A production edge should also enforce request limits.
const attempts = new Map();
const limit = (req, _res, next) => {
  const now = Date.now();
  for (const [ip, value] of attempts) if (value.until <= now) attempts.delete(ip);
  const ip = req.ip;
  if (!attempts.has(ip) && attempts.size >= 10000) {
    return next(new AppError("Too many attempts. Try later.", 429, "RATE_LIMITED"));
  }
  const value = attempts.get(ip) || { count: 0, until: now + 15 * 60 * 1000 };
  value.count++;
  attempts.set(ip, value);
  if (value.count > 20) return next(new AppError("Too many attempts. Try later.", 429, "RATE_LIMITED"));
  next();
};

async function signIn(req, res, user, status) {
  const previousToken = tokenFromCookie(req.headers.cookie);
  await revokeSession(previousToken);
  disconnectSession(previousToken);
  setSessionCookie(res, await createSession(user.id));
  res.status(status).json({ user });
}

router.post("/register", limit, asyncHandler(async (req, res) => {
  const { email, password } = registration.parse(req.body);
  await signIn(req, res, await registerUser(email, password), 201);
}));
router.post("/login", limit, asyncHandler(async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  await signIn(req, res, await loginUser(email, password), 200);
}));
router.get("/me", requireAuth, (req, res) => res.json({ user: req.user }));
router.post("/logout", asyncHandler(async (req, res) => {
  const token = tokenFromCookie(req.headers.cookie);
  await revokeSession(token);
  disconnectSession(token);
  clearSessionCookie(res);
  res.status(204).end();
}));

export default router;
