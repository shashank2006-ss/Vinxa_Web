import http from "node:http";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { closeDb, runMigrations } from "./database/db.js";
import { attachWebSocketServer } from "./websocket/wsServer.js";

async function startServer() {
  await runMigrations();

  const app = createApp();
  const server = http.createServer(app);
  const wss = attachWebSocketServer(server);

  const shutdown = async () => {
    wss.close();
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  server.listen(env.port, () => {
    console.log(`[Vinxa API] Listening on http://localhost:${env.port}`);
    console.log(`[Vinxa WS]  WebSocket ready on ws://localhost:${env.port}/ws/transcribe`);
  });
}

startServer().catch((err) => {
  console.error("[Vinxa Fatal] Failed to start server:", err);
  process.exit(1);
});
