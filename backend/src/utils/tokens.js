import crypto from "node:crypto";

export function newUuid() {
  return crypto.randomUUID();
}

export function generateShareToken() {
  return crypto.randomBytes(24).toString("base64url");
}

export function hashShareToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "")
  );
}
