require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const connectionString = process.env.DATABASE_URL;

const pool = connectionString
  ? new Pool({
      connectionString,
      ssl: {
        rejectUnauthorized: false
      }
    })
  : null;

if (pool) {
  pool.on('error', (err) => {
    console.warn('⚠️ [PostgreSQL Pool] Idle client dropped or connection error:', err.message);
  });
}

// Inline schema fallback so Vercel Serverless never fails if schema.sql isn't traced
const INLINE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role VARCHAR(24) NOT NULL DEFAULT 'member',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(LOWER(email));

CREATE TABLE IF NOT EXISTS subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan VARCHAR(40) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'active',
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    order_id VARCHAR(96),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_exp ON subscriptions(user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS payment_orders (
    id SERIAL PRIMARY KEY,
    order_id VARCHAR(96) UNIQUE NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan VARCHAR(40) NOT NULL,
    amount_idr INTEGER NOT NULL,
    provider VARCHAR(32) NOT NULL DEFAULT 'manual_qris',
    snap_token TEXT,
    payment_url TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    raw_webhook JSONB,
    paid_at TIMESTAMPTZ,
    unique_code INTEGER DEFAULT 0,
    payable_amount_idr INTEGER DEFAULT 0,
    payer_name VARCHAR(160),
    payer_note TEXT,
    proof_image TEXT,
    admin_note TEXT,
    reviewed_by INTEGER,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);

ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS unique_code INTEGER DEFAULT 0;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payable_amount_idr INTEGER DEFAULT 0;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payer_name VARCHAR(160);
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payer_note TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS proof_image TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS admin_note TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS reviewed_by INTEGER;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS research_papers (
    id VARCHAR(160) PRIMARY KEY,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

function assertPool() {
  if (!pool) {
    throw new Error('Database belum terhubung (DATABASE_URL belum diatur di Environment Variables Vercel).');
  }
  return pool;
}

async function initDatabase() {
  const activePool = assertPool();
  const client = await activePool.connect();
  try {
    const schemaPath = path.join(__dirname, 'schema.sql');
    let schemaSql = INLINE_SCHEMA_SQL;
    if (fs.existsSync(schemaPath)) {
      schemaSql = fs.readFileSync(schemaPath, 'utf8') + '\n' +
        `CREATE TABLE IF NOT EXISTS research_papers (
          id VARCHAR(160) PRIMARY KEY,
          payload JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );`;
    }
    await client.query(schemaSql);
  } finally {
    client.release();
  }
}

module.exports = {
  get pool() { return assertPool(); },
  query: (text, params) => assertPool().query(text, params),
  initDatabase
};
