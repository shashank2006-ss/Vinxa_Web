import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env, getServiceCapabilities } from "./config/env.js";
import { healthCheckDb } from "./database/db.js";
import meetingRoutes from "./routes/meetingRoutes.js";
import shareRoutes from "./routes/shareRoutes.js";
import platformRoutes from "./routes/platformRoutes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  const allowedOrigins = env.corsOrigin
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("CORS origin not allowed"));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      const db = await healthCheckDb();
      res.json({
        status: "ok",
        service: "vinxa-web-backend",
        timestamp: new Date().toISOString(),
        database: db,
        capabilities: getServiceCapabilities(),
      });
    } catch (err) {
      res.status(503).json({
        status: "degraded",
        service: "vinxa-web-backend",
        error: err?.message || "Database unavailable",
      });
    }
  });

  app.use("/api/meetings", meetingRoutes);
  app.use("/api/shared", shareRoutes);
  app.use("/api/platforms", platformRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
