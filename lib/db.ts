/**
 * 数据库层：生产用 Railway Postgres（DATABASE_URL），
 * 本地没配 DATABASE_URL 时用 PGlite（WASM 版 Postgres，数据存 .data/），
 * 两边 SQL 完全一致，避免本地/线上行为分叉。
 */
import { Pool } from "pg";

type Row = Record<string, unknown>;

interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec?(sql: string): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  credits INT NOT NULL DEFAULT 0,
  member_plan TEXT,
  member_until TIMESTAMPTZ,
  last_refill_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  sent_count INT NOT NULL DEFAULT 1,
  sent_day DATE NOT NULL DEFAULT CURRENT_DATE,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  delta INT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS redeem_codes (
  code TEXT PRIMARY KEY,
  plan TEXT NOT NULL,
  credits INT NOT NULL,
  member_days INT NOT NULL DEFAULT 0,
  used_by INT REFERENCES users(id),
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  pack TEXT NOT NULL,
  style_id TEXT NOT NULL,
  style_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'started',
  results JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

let dbPromise: Promise<Db> | null = null;

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const pool = new Pool({
      connectionString: url,
      ssl: url.includes("railway.internal") ? undefined : { rejectUnauthorized: false },
      max: 5,
    });
    db = {
      async query(sql, params = []) {
        const r = await pool.query(sql, params as never[]);
        return r.rows;
      },
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite(process.env.PGLITE_DIR || ".data/pglite");
    db = {
      async query(sql, params = []) {
        const r = await pg.query(sql, params as never[]);
        return r.rows as never;
      },
      async exec(sql) {
        await pg.exec(sql);
      },
    };
  }
  if (db.exec) await db.exec(SCHEMA);
  else await db.query(SCHEMA);
  return db;
}

export function getDb(): Promise<Db> {
  if (!dbPromise) dbPromise = createDb();
  return dbPromise;
}

export async function query<T = Row>(sql: string, params?: unknown[]): Promise<T[]> {
  const db = await getDb();
  return db.query<T>(sql, params);
}
