import { runMigrations, closeDb, healthCheckDb } from "./db.js";

async function main() {
  try {
    const health = await healthCheckDb();
    const applied = await runMigrations();
    console.log(
      `[Vinxa DB] Engine: ${health.engine} | Migrations applied: ${
        applied.length ? applied.join(", ") : "already up to date"
      }`
    );
  } catch (err) {
    console.error("[Vinxa DB] Migration failed:", err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}

main();
