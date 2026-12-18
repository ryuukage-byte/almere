/**
 * Almere & Co — Midtrans Snap Payment Gateway Adapter
 * Supports:
 *  - Midtrans Production (`MIDTRANS_IS_PRODUCTION=true` + Server/Client keys)
 *  - Midtrans Sandbox (`MIDTRANS_IS_PRODUCTION=false` + Sandbox Server/Client keys)
 *  - Built-in Demo / Sandbox Simulator (when `MIDTRANS_SERVER_KEY` is not yet configured)
 */

const crypto = require('crypto');
const db = require('../db/index.js');
const { getPlan, ensureAuthSchema } = require('./subscriptions.js');

function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const isProd = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';
  const configured = Boolean(serverKey && clientKey);

  return {
    provider: 'midtrans',
    configured,
    mode: configured ? (isProd ? 'production' : 'sandbox') : 'demo',
    serverKey,
    clientKey: configured ? clientKey : '',
    snapApiUrl: isProd
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    snapJsUrl: isProd
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js'
  };
}

function generateOrderId(planId, userId) {
  const shortPlan = planId === 'bundle_monthly' ? 'BND' : (planId === 'research_weekly' ? 'RES' : 'PRB');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `ALM-${shortPlan}-${userId}-${ts}-${rand}`;
}

/**
 * Creates a Midtrans Snap transaction (or demo checkout order if keys aren't set yet)
 * and persists the pending order into PostgreSQL `payment_orders`.
 */
async function createCheckoutOrder({ user, planId, baseUrl }) {
  const plan = getPlan(planId);
  if (!plan) {
    throw new Error('Paket langganan tidak ditemukan.');
  }

  await ensureAuthSchema();
  const cfg = getMidtransConfig();
  const orderId = generateOrderId(plan.id, user.id);

  // Demo mode when Midtrans keys are not yet configured in .env
  if (!cfg.configured) {
    await db.query(
      `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, provider, status)
       VALUES ($1, $2, $3, $4, 'midtrans_demo', 'pending')`,
      [orderId, user.id, plan.id, plan.priceIdr]
    );

    return {
      mode: 'demo',
      orderId,
      plan,
      amountIdr: plan.priceIdr,
      snapToken: null,
      paymentUrl: null
    };
  }

  // Real Midtrans Snap API Call (QRIS, GoPay, OVO, Dana, ShopeePay, VA)
  const authHeader = 'Basic ' + Buffer.from(`${cfg.serverKey}:`).toString('base64');
  const snapBody = {
    transaction_details: {
      order_id: orderId,
      gross_amount: plan.priceIdr
    },
    item_details: [
      {
        id: plan.id,
        price: plan.priceIdr,
        quantity: 1,
        name: `Almere & Co. — ${plan.name} (${plan.durationDays}d)`
      }
    ],
    customer_details: {
      first_name: user.name || user.email.split('@')[0],
      email: user.email
    },
    enabled_payments: [
      'other_qris',
      'gopay',
      'shopeepay',
      'bca_va',
      'bni_va',
      'bri_va',
      'mandiri_clickpay',
      'echannel',
      'permata_va'
    ],
    callbacks: baseUrl ? { finish: `${baseUrl}/#research` } : undefined
  };

  const res = await fetch(cfg.snapApiUrl, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Authorization': authHeader
    },
    body: JSON.stringify(snapBody),
    signal: AbortSignal.timeout(10000)
  });

  const data = await res.json();
  if (!res.ok || !data.token) {
    const errMsg = (data && (data.error_messages?.join(', ') || data.status_message)) || `Midtrans HTTP ${res.status}`;
    throw new Error(`Gagal membuat transaksi Midtrans: ${errMsg}`);
  }

  await db.query(
    `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, provider, snap_token, payment_url, status)
     VALUES ($1, $2, $3, $4, 'midtrans', $5, $6, 'pending')`,
    [orderId, user.id, plan.id, plan.priceIdr, data.token, data.redirect_url || null]
  );

  return {
    mode: cfg.mode,
    orderId,
    plan,
    amountIdr: plan.priceIdr,
    snapToken: data.token,
    paymentUrl: data.redirect_url || null
  };
}

/**
 * Verifies official Midtrans HTTP notification webhook SHA-512 signature:
 * SHA512(order_id + status_code + gross_amount + ServerKey)
 */
function verifyMidtransSignature(payload) {
  const cfg = getMidtransConfig();
  if (!cfg.serverKey) return false;
  if (!payload || !payload.order_id || !payload.status_code || !payload.gross_amount || !payload.signature_key) {
    return false;
  }

  const raw = `${payload.order_id}${payload.status_code}${payload.gross_amount}${cfg.serverKey}`;
  const expected = crypto.createHash('sha512').update(raw).digest('hex');

  const sigBuf = Buffer.from(String(payload.signature_key));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

module.exports = {
  getMidtransConfig,
  createCheckoutOrder,
  verifyMidtransSignature
};
