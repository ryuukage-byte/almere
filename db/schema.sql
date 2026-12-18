-- Almere & Co — PostgreSQL Schema for Transaction Ledger & Portfolio Engine

CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    reference_id VARCHAR(64) UNIQUE,
    type VARCHAR(32) NOT NULL, -- BUY, SELL, DEPOSIT, WITHDRAWAL, TRANSFER, FEE
    asset VARCHAR(32) NOT NULL, -- BTC, HYPE, IDR, USDC, etc.
    quantity NUMERIC(24, 8) NOT NULL DEFAULT 0,
    rate_idr NUMERIC(24, 2) DEFAULT 0,
    amount_idr NUMERIC(24, 2) DEFAULT 0,
    fee_idr NUMERIC(24, 2) DEFAULT 0,
    total_received NUMERIC(24, 8) DEFAULT 0,
    currency VARCHAR(16) DEFAULT 'IDR',
    tx_timestamp TIMESTAMPTZ NOT NULL,
    status VARCHAR(32) DEFAULT 'COMPLETED', -- COMPLETED, PENDING, CANCELLED
    source VARCHAR(64) DEFAULT 'TRIV_SCREENSHOT',
    raw_ocr JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_asset ON transactions(asset);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
CREATE INDEX IF NOT EXISTS idx_transactions_timestamp ON transactions(tx_timestamp);

CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    id SERIAL PRIMARY KEY,
    snapshot_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_value_usd NUMERIC(24, 2) NOT NULL,
    total_value_idr NUMERIC(24, 2) NOT NULL,
    holdings_json JSONB NOT NULL,
    cash_idr NUMERIC(24, 2) DEFAULT 0,
    cash_usd NUMERIC(24, 2) DEFAULT 0,
    btc_price_usd NUMERIC(24, 2),
    hype_price_usd NUMERIC(24, 2),
    usd_idr_rate NUMERIC(24, 2),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_snapshots_time ON portfolio_snapshots(snapshot_time);

-- ============================================================================
-- Almere & Co — Members, Subscriptions & Midtrans Payment Orders
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role VARCHAR(24) NOT NULL DEFAULT 'member', -- 'member' | 'admin'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(LOWER(email));

CREATE TABLE IF NOT EXISTS subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan VARCHAR(40) NOT NULL, -- 'research_weekly' | 'probability_weekly' | 'bundle_monthly'
    status VARCHAR(24) NOT NULL DEFAULT 'active', -- 'active' | 'expired' | 'cancelled'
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
    provider VARCHAR(32) NOT NULL DEFAULT 'midtrans', -- 'midtrans' | 'midtrans_demo'
    snap_token TEXT,
    payment_url TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'pending', -- 'pending' | 'paid' | 'expired' | 'failed'
    raw_webhook JSONB,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);

-- Safe migrations for Manual QRIS Bisnis & Admin Verification fields
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS unique_code INTEGER DEFAULT 0;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payable_amount_idr INTEGER DEFAULT 0;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payer_name VARCHAR(160);
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS payer_note TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS proof_image TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS admin_note TEXT;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS reviewed_by INTEGER;
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
