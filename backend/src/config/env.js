import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../../..");
const BACKEND_DIR = path.resolve(__dirname, "../..");

// Load root .env first, then backend/.env (backend/.env overrides root if present)
const rootEnvPath = path.join(ROOT_DIR, ".env");
const backendEnvPath = path.join(BACKEND_DIR, ".env");

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath, override: true });
}

export const env = {
  rootDir: ROOT_DIR,
  backendDir: BACKEND_DIR,
  port: parseInt(process.env.PORT || "4000", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  publicAppUrl: process.env.PUBLIC_APP_URL || "http://localhost:5173",
  databaseUrl: process.env.DATABASE_URL?.trim() || "",
  pgliteDataDir:
    process.env.PGLITE_DATA_DIR?.trim() || path.join(ROOT_DIR, "database", "pgdata"),
  deepgramApiKey: process.env.DEEPGRAM_API_KEY?.trim() || "",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
};

export function getServiceCapabilities() {
  return {
    database: {
      mode: env.databaseUrl ? "postgresql" : "embedded-pglite",
      configured: true,
    },
    stt: {
      deepgramConfigured: Boolean(env.deepgramApiKey),
      geminiLiveConfigured: Boolean(env.geminiApiKey),
      availableProviders: [
        ...(env.deepgramApiKey ? ["deepgram"] : []),
        ...(env.geminiApiKey ? ["gemini-live"] : []),
      ],
      ready: Boolean(env.deepgramApiKey || env.geminiApiKey),
    },
    ai: {
      geminiConfigured: Boolean(env.geminiApiKey),
      model: "gemini-4-hydrogen",
      ready: Boolean(env.geminiApiKey),
    },
  };
}
