import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env, getServiceCapabilities } from "./config/env.js";
import { healthCheckDb } from "./database/db.js";
import authRoutes from "./routes/authRoutes.js";
import { originAllowed, requireAuth } from "./middleware/auth.js";
import { AppError } from "./utils/errors.js";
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

  app.use((req, _res, next) => {
    if (!originAllowed(req.headers.origin)) return next(new AppError("Origin not allowed.", 403, "ORIGIN_DENIED"));
    next();
  });
  app.use(cors({ origin: (origin, cb) => cb(null, originAllowed(origin)), credentials: true }));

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

  app.use("/api/auth", authRoutes);
  app.use("/api/meetings", requireAuth, meetingRoutes);
  app.use("/api/shared", shareRoutes);
  app.use("/api/platforms", platformRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
