/**
 * Almere & Co — Subscription Plans & Entitlements Engine
 * Backed by Neon PostgreSQL (`subscriptions` & `payment_orders` tables).
 */

const db = require('../db/index.js');

const PLANS = {
  research_weekly: {
    id: 'research_weekly',
    name: 'Research Pass',
    shortName: 'Research Only',
    badge: 'Weekly',
    priceIdr: 15000,
    durationDays: 7,
    periodLabel: '/ minggu',
    grants: ['research'],
    featured: false,
    description: 'Akses penuh seluruh Institutional Research Papers, Key Takeaways, tabel analisis, & file PDF resmi selama 7 hari.'
  },
  bundle_monthly: {
    id: 'bundle_monthly',
    name: 'All-Access Bundle',
    shortName: 'Research + Probability',
    badge: 'Best Value · Hemat 79%',
    priceIdr: 25000,
    durationDays: 30,
    periodLabel: '/ bulan',
    grants: ['research', 'probability'],
    featured: true,
    description: 'Akses penuh ke seluruh Research Papers + Live Bitcoin Probability Data, grafik historis, & seluruh target BTC selama 30 hari.'
  },
  probability_weekly: {
    id: 'probability_weekly',
    name: 'Probability Pass',
    shortName: 'Probability Only',
    badge: 'Weekly',
    priceIdr: 15000,
    durationDays: 7,
    periodLabel: '/ minggu',
    grants: ['probability'],
    featured: false,
    description: 'Akses penuh ke seluruh target Bitcoin aktif (Upside & Downside), grafik historis 1M–1Y, Key Levels & Telemetry selama 7 hari.'
  }
};

function getPlan(planId) {
  return PLANS[planId] || null;
}

function getAllPlans() {
  return [PLANS.research_weekly, PLANS.bundle_monthly, PLANS.probability_weekly];
}

/**
 * Ensures subscription tables exist (helpful on Vercel cold starts).
 */
let schemaReady = false;
async function ensureAuthSchema() {
  if (schemaReady) return;
  await db.initDatabase();
  schemaReady = true;
}

/**
 * Computes active entitlements for a logged-in user.
 */
async function getUserEntitlements(user) {
  if (!user) {
    return {
      isAdmin: false,
      hasResearch: false,
      hasProbability: false,
      researchExpiresAt: null,
      probabilityExpiresAt: null,
      activeSubscriptions: []
    };
  }

  const isAdmin = user.role === 'admin';
  let rows = [];

  try {
    await ensureAuthSchema();
    const res = await db.query(
      `SELECT id, plan, status, starts_at, expires_at, order_id
       FROM subscriptions
       WHERE user_id = $1 AND status = 'active' AND expires_at > NOW()
       ORDER BY expires_at DESC`,
      [user.id]
    );
    rows = res.rows || [];
  } catch (err) {
    console.warn('[Subscriptions] DB query warning:', err.message);
  }

  let hasResearch = isAdmin;
  let hasProbability = isAdmin;
  let researchExpiresAt = null;
  let probabilityExpiresAt = null;

  for (const sub of rows) {
    const planObj = getPlan(sub.plan);
    if (!planObj) continue;
    const expIso = new Date(sub.expires_at).toISOString();

    if (planObj.grants.includes('research')) {
      hasResearch = true;
      if (!researchExpiresAt || expIso > researchExpiresAt) {
        researchExpiresAt = expIso;
      }
    }
    if (planObj.grants.includes('probability')) {
      hasProbability = true;
      if (!probabilityExpiresAt || expIso > probabilityExpiresAt) {
        probabilityExpiresAt = expIso;
      }
    }
  }

  return {
    isAdmin,
    hasResearch,
    hasProbability,
    researchExpiresAt,
    probabilityExpiresAt,
    activeSubscriptions: rows.map(r => ({
      id: r.id,
      plan: r.plan,
      planName: getPlan(r.plan)?.name || r.plan,
      status: r.status,
      startsAt: r.starts_at,
      expiresAt: r.expires_at,
      orderId: r.order_id
    }))
  };
}

/**
 * Idempotently marks an order as paid and activates (or extends) the user's subscription.
 */
async function activateSubscriptionForOrder(orderId, rawWebhookPayload = null) {
  await ensureAuthSchema();
  const client = await db.pool.connect();

  try {
    await client.query('BEGIN');

    const orderRes = await client.query(
      'SELECT * FROM payment_orders WHERE order_id = $1 FOR UPDATE',
      [orderId]
    );
    const order = orderRes.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      throw new Error(`Order ${orderId} not found`);
    }

    // Already paid -> idempotent success
    if (order.status === 'paid') {
      await client.query('COMMIT');
      return { alreadyPaid: true, order };
    }

    const plan = getPlan(order.plan);
    if (!plan) {
      await client.query('ROLLBACK');
      throw new Error(`Invalid plan on order ${orderId}`);
    }

    // Check if user already has an active subscription for the same plan to extend from expires_at
    const existingRes = await client.query(
      `SELECT expires_at FROM subscriptions
       WHERE user_id = $1 AND plan = $2 AND status = 'active' AND expires_at > NOW()
       ORDER BY expires_at DESC LIMIT 1`,
      [order.user_id, order.plan]
    );

    const baseTime = existingRes.rows[0]?.expires_at
      ? new Date(existingRes.rows[0].expires_at)
      : new Date();
    const newExpiresAt = new Date(baseTime.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);

    await client.query(
      `UPDATE payment_orders
       SET status = 'paid',
           paid_at = NOW(),
           updated_at = NOW(),
           raw_webhook = COALESCE($2::jsonb, raw_webhook)
       WHERE order_id = $1`,
      [orderId, rawWebhookPayload ? JSON.stringify(rawWebhookPayload) : null]
    );

    const subRes = await client.query(
      `INSERT INTO subscriptions (user_id, plan, status, starts_at, expires_at, order_id)
       VALUES ($1, $2, 'active', $3, $4, $5)
       RETURNING *`,
      [order.user_id, order.plan, baseTime.toISOString(), newExpiresAt.toISOString(), orderId]
    );

    await client.query('COMMIT');
    return {
      alreadyPaid: false,
      order: { ...order, status: 'paid' },
      subscription: subRes.rows[0]
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

async function updateOrderStatus(orderId, status, rawWebhookPayload = null) {
  await ensureAuthSchema();
  await db.query(
    `UPDATE payment_orders
     SET status = $2,
         updated_at = NOW(),
         raw_webhook = COALESCE($3::jsonb, raw_webhook)
     WHERE order_id = $1 AND status <> 'paid'`,
    [orderId, status, rawWebhookPayload ? JSON.stringify(rawWebhookPayload) : null]
  );
}

async function getUserOrders(userId, limit = 10) {
  await ensureAuthSchema();
  const res = await db.query(
    `SELECT order_id, plan, amount_idr, payable_amount_idr, unique_code, provider, status,
            payer_name, admin_note, (proof_image IS NOT NULL AND proof_image <> '') AS has_proof,
            paid_at, created_at
     FROM payment_orders
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, limit]
  );
  return (res.rows || []).map(o => ({
    orderId: o.order_id,
    plan: o.plan,
    planName: getPlan(o.plan)?.name || o.plan,
    amountIdr: o.amount_idr,
    payableAmountIdr: o.payable_amount_idr || o.amount_idr,
    uniqueCode: o.unique_code || 0,
    provider: o.provider,
    status: o.status,
    payerName: o.payer_name || '',
    adminNote: o.admin_note || '',
    hasProof: Boolean(o.has_proof),
    paidAt: o.paid_at,
    createdAt: o.created_at
  }));
}

module.exports = {
  PLANS,
  getPlan,
  getAllPlans,
  ensureAuthSchema,
  getUserEntitlements,
  activateSubscriptionForOrder,
  updateOrderStatus,
  getUserOrders
};
