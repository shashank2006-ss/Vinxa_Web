import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { query } from "../database/db.js";
import { AppError } from "../utils/errors.js";
import { env } from "../config/env.js";

const derive = promisify(scrypt);
const cookieName = "vinxa_session";
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const digest = (value) => createHash("sha256").update(value).digest("hex");

async function passwordHash(password, salt = randomBytes(16).toString("hex")) {
  const key = await derive(password, salt, 64);
  return salt + ":" + key.toString("hex");
}

export async function registerUser(email, password) {
  const result = await query(
    "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, email",
    [randomUUID(), email, await passwordHash(password)]
  );
  if (!result.rows.length) {
    throw new AppError("An account already exists. Please sign in.", 409, "ACCOUNT_EXISTS");
  }
  return result.rows[0];
}

export async function loginUser(email, password) {
  const { rows } = await query("SELECT id, email, password_hash FROM users WHERE email = $1", [email]);
  const user = rows[0];
  // Perform the same expensive derivation even when the email is unknown.
  const expected = user?.password_hash || ("0".repeat(32) + ":" + "0".repeat(128));
  const actual = await passwordHash(password, expected.split(":")[0]);
  if (!user || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) {
    throw new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
  }
  return { id: user.id, email: user.email };
}

export async function createSession(userId) {
  const token = randomBytes(32).toString("hex");
  await query("DELETE FROM user_sessions WHERE expires_at <= NOW()");
  await query("INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
    [digest(token), userId, new Date(Date.now() + sessionLifetime)]);
  return token;
}

export function tokenFromCookie(header = "") {
  // Tokens are generated as lowercase hex; reject malformed or multiple cookies.
  const values = header.split(";").map((p) => p.trim()).filter((p) => p.startsWith(cookieName + "="));
  const value = values.length === 1 ? values[0].slice(cookieName.length + 1) : "";
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export async function sessionFromCookie(header) {
  const token = tokenFromCookie(header);
  if (!token) return null;
  const { rows } = await query(
    `SELECT u.id, u.email, s.expires_at FROM user_sessions s
      JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [digest(token)]
  );
  return rows.length ? { user: { id: rows[0].id, email: rows[0].email }, token, expiresAt: rows[0].expires_at } : null;
}

export async function revokeSession(token) {
  if (token) await query("DELETE FROM user_sessions WHERE token_hash = $1", [digest(token)]);
}

function cookieOptions() {
  return { httpOnly: true, secure: env.nodeEnv === "production", sameSite: "strict", path: "/" };
}
export function setSessionCookie(res, token) {
  res.cookie(cookieName, token, { ...cookieOptions(), maxAge: sessionLifetime });
}
export function clearSessionCookie(res) {
  res.clearCookie(cookieName, cookieOptions());
}
