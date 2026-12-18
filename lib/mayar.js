/**
 * Almere & Co — Mayar.id Headless Payment API Adapter
 * Supports:
 *  - Mayar Production (`MAYAR_IS_SANDBOX=false`, https://api.mayar.id/hl/v1/payment/create)
 *  - Mayar Sandbox (`MAYAR_IS_SANDBOX=true`, https://api.mayar.club/hl/v1/payment/create)
 *  - Built-in Demo / QRIS Sandbox Simulator (when `MAYAR_API_KEY` is not yet configured)
 */

const crypto = require('crypto');
const db = require('../db/index.js');
const { getPlan, ensureAuthSchema } = require('./subscriptions.js');

function getMayarConfig() {
  const apiKey = (process.env.MAYAR_API_KEY || '').trim();
  const webhookToken = (process.env.MAYAR_WEBHOOK_TOKEN || '').trim();
  const isSandbox = String(process.env.MAYAR_IS_SANDBOX || 'false').toLowerCase() === 'true';
  const configured = Boolean(apiKey);

  const baseHost = isSandbox ? 'https://api.mayar.club' : 'https://api.mayar.id';

  return {
    provider: 'mayar',
    configured,
    mode: configured ? (isSandbox ? 'sandbox' : 'production') : 'demo',
    apiKey,
    webhookToken,
    createPaymentUrl: `${baseHost}/hl/v1/payment/create`
  };
}

function generateOrderId(planId, userId) {
  const shortPlan = planId === 'bundle_monthly' ? 'BND' : (planId === 'research_weekly' ? 'RES' : 'PRB');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `ALM-${shortPlan}-${userId}-${ts}-${rand}`;
}

/**
 * Creates a Mayar Single Payment link (or demo checkout order if API key isn't set yet)
 * and persists the pending order into Neon PostgreSQL `payment_orders`.
 */
async function createMayarCheckoutOrder({ user, planId, baseUrl, mobile }) {
  const plan = getPlan(planId);
  if (!plan) {
    throw new Error('Paket langganan tidak ditemukan.');
  }

  await ensureAuthSchema();
  const cfg = getMayarConfig();
  const orderId = generateOrderId(plan.id, user.id);

  // Built-in Demo Simulator when MAYAR_API_KEY is not configured yet
  if (!cfg.configured) {
    await db.query(
      `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, provider, status)
       VALUES ($1, $2, $3, $4, 'mayar_demo', 'pending')`,
      [orderId, user.id, plan.id, plan.priceIdr]
    );

    return {
      provider: 'mayar',
      mode: 'demo',
      orderId,
      plan,
      amountIdr: plan.priceIdr,
      paymentUrl: null
    };
  }

  // Real Mayar Headless API — POST /hl/v1/payment/create
  const expiredAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24h expiry
  const cleanRedirect = baseUrl
    ? `${baseUrl.replace(/\/+$/, '')}/?paid=1#${plan.id === 'probability_weekly' ? 'probability' : 'research'}`
    : 'https://almereandco.com/?paid=1#research';

  const requestBody = {
    name: user.name || user.email.split('@')[0],
    email: user.email,
    amount: plan.priceIdr,
    mobile: (mobile && String(mobile).trim()) || '080000000000',
    redirectUrl: cleanRedirect,
    description: `Almere & Co. — ${plan.name} (${plan.durationDays} hari) [${orderId}]`,
    expiredAt,
    extraData: orderId
  };

  const res = await fetch(cfg.createPaymentUrl, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cfg.apiKey}`
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(12000)
  });

  const data = await res.json();
  const paymentLink = data?.data?.link || data?.link || null;
  const mayarTxId = data?.data?.transactionId || data?.data?.id || null;

  if (!res.ok || !paymentLink) {
    const errMsg = data?.messages || data?.message || data?.error || `Mayar HTTP ${res.status}`;
    throw new Error(`Gagal membuat link pembayaran Mayar: ${errMsg}`);
  }

  await db.query(
    `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, provider, snap_token, payment_url, status)
     VALUES ($1, $2, $3, $4, 'mayar', $5, $6, 'pending')`,
    [orderId, user.id, plan.id, plan.priceIdr, mayarTxId ? String(mayarTxId) : null, paymentLink]
  );

  return {
    provider: 'mayar',
    mode: cfg.mode,
    orderId,
    plan,
    amountIdr: plan.priceIdr,
    paymentUrl: paymentLink
  };
}

/**
 * Verifies Mayar Webhook authenticity via shared secret token
 * (checked in `x-callback-token` / `x-mayar-token` header OR `?token=...` query param).
 */
function verifyMayarWebhookRequest(req) {
  const cfg = getMayarConfig();
  if (!cfg.webhookToken) {
    // Require MAYAR_WEBHOOK_TOKEN in production; only allow tokenless test if not configured in demo
    return !cfg.configured;
  }

  const candidate =
    req.headers?.['x-callback-token'] ||
    req.headers?.['x-mayar-token'] ||
    req.headers?.['x-webhook-token'] ||
    req.query?.token ||
    '';

  const candBuf = Buffer.from(String(candidate));
  const expBuf = Buffer.from(cfg.webhookToken);
  if (candBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(candBuf, expBuf);
}

/**
 * Resolves our internal `order_id` from a Mayar webhook payload.
 * Checks extraData, [ALM-...] tag in description, Mayar transactionId, or latest matching pending email+amount.
 */
async function resolveOrderIdFromMayarWebhook(payload) {
  const data = payload?.data || payload || {};

  // 1. Direct extraData match
  const extra = data.extraData || data.extra_data || payload?.extraData;
  if (typeof extra === 'string' && extra.startsWith('ALM-')) {
    return extra.trim();
  }
  if (extra && typeof extra === 'object' && typeof extra.orderId === 'string') {
    return extra.orderId.trim();
  }

  // 2. Embedded [ALM-...] tag in productDescription / description / productName
  const textFields = [data.productDescription, data.description, data.productName, data.note].filter(Boolean).join(' ');
  const tagMatch = textFields.match(/\b(ALM-[A-Z0-9-]+)\b/);
  if (tagMatch) {
    return tagMatch[1];
  }

  // 3. Stored Mayar transactionId / id in payment_orders.snap_token
  const mayarId = data.transactionId || data.id;
  if (mayarId) {
    const res = await db.query(
      'SELECT order_id FROM payment_orders WHERE snap_token = $1 LIMIT 1',
      [String(mayarId)]
    );
    if (res.rows[0]?.order_id) return res.rows[0].order_id;
  }

  // 4. Fallback: latest pending Mayar order matching customerEmail + amount
  const email = (data.customerEmail || data.email || '').trim().toLowerCase();
  const amount = Math.round(Number(data.amount || 0));
  if (email && amount > 0) {
    const res = await db.query(
      `SELECT po.order_id
       FROM payment_orders po
       JOIN users u ON u.id = po.user_id
       WHERE LOWER(u.email) = $1
         AND po.amount_idr = $2
         AND po.status = 'pending'
       ORDER BY po.created_at DESC
       LIMIT 1`,
      [email, amount]
    );
    if (res.rows[0]?.order_id) return res.rows[0].order_id;
  }

  return null;
}

module.exports = {
  getMayarConfig,
  createMayarCheckoutOrder,
  verifyMayarWebhookRequest,
  resolveOrderIdFromMayarWebhook
};
