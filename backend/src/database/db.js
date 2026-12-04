import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";
import { env } from "../config/env.js";

const { Pool } = pg;

let pool = null;
let pglite = null;
let initPromise = null;
let migrationsApplied = false;

async function ensureInitialized() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (env.databaseUrl) {
      const needsSsl =
        env.databaseUrl.includes("supabase") ||
        env.databaseUrl.includes("sslmode=require") ||
        process.env.PGSSL === "true";

      pool = new Pool({
        connectionString: env.databaseUrl,
        ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
        max: 15,
        idleTimeoutMillis: 30000,
      });
      await pool.query("SELECT 1");
    } else {
      if (env.pgliteDataDir !== "memory://") {
        fs.mkdirSync(env.pgliteDataDir, { recursive: true });
      }
      pglite = new PGlite(env.pgliteDataDir);
      await pglite.waitReady;
    }

    if (!migrationsApplied) {
      await runMigrationsInternal();
      migrationsApplied = true;
    }
  })();

  return initPromise;
}

async function rawQuery(sql, params = []) {
  if (pool) {
    return pool.query(sql, params);
  }
  return pglite.query(sql, params);
}

async function rawExec(sql) {
  if (pool) {
    return pool.query(sql);
  }
  return pglite.exec(sql);
}

async function runMigrationsInternal() {
  const migrationsDir = path.join(env.rootDir, "database", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  await rawExec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const appliedRes = await rawQuery("SELECT version FROM schema_migrations");
  const applied = new Set(appliedRes.rows.map((r) => r.version));

  const newlyApplied = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    await rawExec("BEGIN");
    try {
      await rawExec(sql);
      await rawQuery("INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [
        file,
      ]);
      await rawExec("COMMIT");
      newlyApplied.push(file);
    } catch (err) {
      await rawExec("ROLLBACK");
      throw err;
    }
  }
  return newlyApplied;
}

export async function runMigrations() {
  await ensureInitialized();
  return runMigrationsInternal();
}

export async function query(sql, params = []) {
  await ensureInitialized();
  return rawQuery(sql, params);
}

export async function transaction(fn) {
  await ensureInitialized();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn({
        query: (sql, params = []) => client.query(sql, params),
      });
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  // PGlite single-connection transaction
  return pglite.transaction(async (tx) => {
    return fn({
      query: (sql, params = []) => tx.query(sql, params),
    });
  });
}

export async function healthCheckDb() {
  await ensureInitialized();
  await rawQuery("SELECT 1 AS ok");
  return {
    connected: true,
    engine: pool ? "postgresql" : "embedded-pglite",
  };
}

export async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (pglite) {
    await pglite.close();
    pglite = null;
  }
  initPromise = null;
  migrationsApplied = false;
}
