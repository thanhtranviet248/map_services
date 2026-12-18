// Postgres của console: dùng chung instance kong-db nhưng database riêng "console".
import pg from 'pg';

const base = {
  host: process.env.PG_HOST ?? 'kong-db',
  port: +(process.env.PG_PORT ?? 5432),
  user: process.env.PG_USER ?? 'kong',
  password: process.env.PG_PASSWORD ?? 'kong',
};
const DB_NAME = process.env.PG_DATABASE ?? 'console';

export let pool;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id            serial PRIMARY KEY,
  slug          text UNIQUE NOT NULL,          -- = Kong consumer username
  name          text NOT NULL,
  company       text,
  contact_email text,
  phone         text,
  tier          text NOT NULL DEFAULT 'basic',
  status        text NOT NULL DEFAULT 'active', -- active | suspended
  notes         text,
  kong_consumer_id text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  email         text UNIQUE NOT NULL,
  name          text,
  password_hash text NOT NULL,
  role          text NOT NULL,                  -- admin | customer
  customer_id   int REFERENCES customers(id) ON DELETE CASCADE,
  must_change_password boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS api_keys (
  id            serial PRIMARY KEY,
  customer_id   int NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label         text NOT NULL,
  key           text NOT NULL,
  kong_credential_id text UNIQUE,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'active', -- active | disabled | revoked
  created_at    timestamptz NOT NULL DEFAULT now(),
  rotated_at    timestamptz,
  revoked_at    timestamptz,
  last_used_at  timestamptz
);
CREATE TABLE IF NOT EXISTS usage_hourly (
  bucket        timestamptz NOT NULL,
  key_id        int NOT NULL DEFAULT 0,         -- 0 = không có key hợp lệ
  customer_id   int NOT NULL DEFAULT 0,
  service       text NOT NULL,
  status        int NOT NULL,
  count         bigint NOT NULL DEFAULT 0,
  latency_ms    bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, customer_id, key_id, service, status)
);
-- Nâng cấp: khoá chính cũ thiếu customer_id
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
      WHERE c.relname = 'usage_hourly' AND i.indisprimary AND i.indnatts = 4) > 0 THEN
    ALTER TABLE usage_hourly DROP CONSTRAINT usage_hourly_pkey;
    ALTER TABLE usage_hourly ADD PRIMARY KEY (bucket, customer_id, key_id, service, status);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS usage_customer_idx ON usage_hourly (customer_id, bucket);
CREATE TABLE IF NOT EXISTS audit_log (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  user_id       int,
  user_email    text,
  customer_id   int,
  action        text NOT NULL,
  detail        jsonb
);
CREATE INDEX IF NOT EXISTS audit_customer_idx ON audit_log (customer_id, at DESC);
`;

export async function initDb() {
  for (let i = 0; ; i++) {
    try {
      const admin = new pg.Client({ ...base, database: process.env.PG_ADMIN_DATABASE ?? 'kong' });
      await admin.connect();
      const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [DB_NAME]);
      if (!rowCount) await admin.query(`CREATE DATABASE "${DB_NAME}"`);
      await admin.end();
      break;
    } catch (e) {
      if (i > 30) throw e;
      console.log(`[db] chờ Postgres… (${e.message})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  pool = new pg.Pool({ ...base, database: DB_NAME, max: 10 });
  await pool.query(SCHEMA);
}

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] ?? null;
export const many = async (text, params) => (await pool.query(text, params)).rows;

export async function audit(user, customerId, action, detail = {}) {
  await q('INSERT INTO audit_log (user_id, user_email, customer_id, action, detail) VALUES ($1,$2,$3,$4,$5)',
    [user?.id ?? null, user?.email ?? null, customerId ?? null, action, detail]);
}
