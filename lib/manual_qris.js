/**
 * Almere & Co — Manual QRIS Bisnis (DANA Bisnis) Checkout & Admin Verification Engine
 * Zero payment gateway fees. Direct QRIS payment + screenshot proof + Admin ACC Dashboard.
 */

const crypto = require('crypto');
const db = require('../db/index.js');
const { getPlan, ensureAuthSchema, activateSubscriptionForOrder } = require('./subscriptions.js');

const QRIS_IMAGE_PATH = 'assets/qris-dana-bisnis.jpg';
const QRIS_MERCHANT_NAME = 'Almere & Co. (DANA Bisnis)';

function generateOrderId(planId, userId) {
  const shortPlan = planId === 'bundle_monthly' ? 'BND' : (planId === 'research_weekly' ? 'RES' : 'PRB');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `ALM-${shortPlan}-${userId}-${ts}-${rand}`;
}

function generateUniqueCode() {
  // 3-digit verification code between 101 and 899 so incoming DANA Bisnis transfers are easy to match
  return 101 + crypto.randomInt(0, 798);
}

/**
 * Creates a pending Manual QRIS order with a unique 3-digit transfer code.
 */
async function createManualQrisOrder({ user, planId }) {
  const plan = getPlan(planId);
  if (!plan) {
    throw new Error('Paket langganan tidak ditemukan.');
  }

  await ensureAuthSchema();
  const orderId = generateOrderId(plan.id, user.id);
  const uniqueCode = generateUniqueCode();
  const payableAmountIdr = plan.priceIdr + uniqueCode;

  await db.query(
    `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, unique_code, payable_amount_idr, provider, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'manual_qris', 'pending')`,
    [orderId, user.id, plan.id, plan.priceIdr, uniqueCode, payableAmountIdr]
  );

  return {
    provider: 'manual_qris',
    mode: 'manual_qris',
    orderId,
    plan,
    amountIdr: plan.priceIdr,
    uniqueCode,
    payableAmountIdr,
    qrisImageUrl: QRIS_IMAGE_PATH,
    merchantName: QRIS_MERCHANT_NAME
  };
}

/**
 * Member uploads transfer proof screenshot + sender name for Admin ACC.
 */
async function submitPaymentProof({ user, orderId, payerName, payerNote, proofImage }) {
  await ensureAuthSchema();

  if (!orderId) throw new Error('Order ID wajib diisi.');
  const cleanPayer = String(payerName || '').trim().slice(0, 150);
  const cleanNote = String(payerNote || '').trim().slice(0, 400);
  if (!cleanPayer) throw new Error('Nama pengirim / akun e-wallet atau bank wajib diisi.');

  let cleanProof = '';
  if (proofImage && typeof proofImage === 'string') {
    if (!proofImage.startsWith('data:image/')) {
      throw new Error('Format bukti transfer harus berupa gambar (JPG/PNG/WebP).');
    }
    if (proofImage.length > 2.2 * 1024 * 1024) {
      throw new Error('Ukuran gambar bukti transfer terlalu besar. Mohon unggah foto di bawah 1.5MB.');
    }
    cleanProof = proofImage;
  } else {
    throw new Error('Bukti transfer (screenshot pembayaran QRIS) wajib diunggah.');
  }

  const check = await db.query(
    'SELECT id, user_id, status FROM payment_orders WHERE order_id = $1',
    [orderId]
  );
  const order = check.rows[0];
  if (!order || order.user_id !== user.id) {
    throw new Error('Order tidak ditemukan.');
  }
  if (order.status === 'paid') {
    throw new Error('Order ini sudah terverifikasi dan aktif.');
  }

  await db.query(
    `UPDATE payment_orders
     SET status = 'waiting_verification',
         payer_name = $2,
         payer_note = $3,
         proof_image = $4,
         admin_note = NULL,
         updated_at = NOW()
     WHERE order_id = $1`,
    [orderId, cleanPayer, cleanNote, cleanProof]
  );

  return { success: true, orderId, status: 'waiting_verification' };
}

/**
 * Fetches full revenue statistics, pending ACC queue, order history, and active members for Admin.
 */
async function getAdminDashboardData() {
  await ensureAuthSchema();

  const [revRes, countsRes, usersCountRes, activeSubsRes, planBreakdownRes, monthlyRes, ordersRes, membersRes] = await Promise.all([
    db.query(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_idr ELSE 0 END), 0) AS total_revenue,
        COALESCE(SUM(CASE WHEN status = 'paid' AND COALESCE(paid_at, updated_at) >= date_trunc('month', NOW()) THEN amount_idr ELSE 0 END), 0) AS month_revenue,
        COALESCE(SUM(CASE WHEN status = 'paid' AND COALESCE(paid_at, updated_at) >= date_trunc('day', NOW()) THEN amount_idr ELSE 0 END), 0) AS today_revenue,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN COALESCE(NULLIF(payable_amount_idr, 0), amount_idr) ELSE 0 END), 0) AS total_gross_received
      FROM payment_orders
    `),
    db.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'waiting_verification') AS waiting_acc,
        COUNT(*) FILTER (WHERE status = 'pending') AS awaiting_proof,
        COUNT(*) FILTER (WHERE status = 'paid') AS paid_count,
        COUNT(*) FILTER (WHERE status = 'rejected') AS rejected_count
      FROM payment_orders
    `),
    db.query('SELECT COUNT(*) AS total_users FROM users'),
    db.query(`
      SELECT COUNT(DISTINCT user_id) AS active_members
      FROM subscriptions
      WHERE status = 'active' AND expires_at > NOW()
    `),
    db.query(`
      SELECT plan, COUNT(*) AS count, COALESCE(SUM(amount_idr), 0) AS revenue
      FROM payment_orders
      WHERE status = 'paid'
      GROUP BY plan
    `),
    db.query(`
      SELECT
        to_char(date_trunc('month', COALESCE(paid_at, updated_at)), 'YYYY-MM') AS ym,
        to_char(date_trunc('month', COALESCE(paid_at, updated_at)), 'Mon YY') AS label,
        COALESCE(SUM(amount_idr), 0) AS revenue,
        COUNT(*) AS orders
      FROM payment_orders
      WHERE status = 'paid'
        AND COALESCE(paid_at, updated_at) >= date_trunc('month', NOW()) - INTERVAL '5 months'
      GROUP BY 1, 2
      ORDER BY 1 ASC
    `),
    db.query(`
      SELECT
        po.order_id, po.plan, po.amount_idr, po.unique_code, po.payable_amount_idr,
        po.provider, po.status, po.payer_name, po.payer_note, po.proof_image,
        po.admin_note, po.paid_at, po.reviewed_at, po.created_at,
        u.id AS user_id, u.name AS user_name, u.email AS user_email
      FROM payment_orders po
      JOIN users u ON u.id = po.user_id
      ORDER BY
        CASE po.status
          WHEN 'waiting_verification' THEN 0
          WHEN 'pending' THEN 1
          WHEN 'paid' THEN 2
          ELSE 3
        END ASC,
        po.created_at DESC
      LIMIT 60
    `),
    db.query(`
      SELECT
        s.id, s.user_id, s.plan, s.starts_at, s.expires_at, s.order_id,
        u.name AS user_name, u.email AS user_email, u.role AS user_role
      FROM subscriptions s
      JOIN users u ON u.id = s.user_id
      WHERE s.status = 'active' AND s.expires_at > NOW()
      ORDER BY s.expires_at DESC
      LIMIT 80
    `)
  ]);

  const rev = revRes.rows[0] || {};
  const cnt = countsRes.rows[0] || {};

  // Fill last 6 months cleanly even if a month has Rp 0
  const monthMap = new Map(monthlyRes.rows.map(r => [r.ym, { label: r.label, revenue: Number(r.revenue) || 0, orders: Number(r.orders) || 0 }]));
  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthlySeries = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const found = monthMap.get(ym);
    monthlySeries.push({
      ym,
      label: found ? found.label : `${monthsShort[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
      revenue: found ? found.revenue : 0,
      orders: found ? found.orders : 0
    });
  }

  return {
    stats: {
      totalRevenueIdr: Number(rev.total_revenue) || 0,
      totalGrossReceivedIdr: Number(rev.total_gross_received) || 0,
      monthRevenueIdr: Number(rev.month_revenue) || 0,
      todayRevenueIdr: Number(rev.today_revenue) || 0,
      waitingAccCount: Number(cnt.waiting_acc) || 0,
      awaitingProofCount: Number(cnt.awaiting_proof) || 0,
      paidCount: Number(cnt.paid_count) || 0,
      rejectedCount: Number(cnt.rejected_count) || 0,
      totalUsersCount: Number(usersCountRes.rows[0]?.total_users) || 0,
      activeMembersCount: Number(activeSubsRes.rows[0]?.active_members) || 0
    },
    planBreakdown: planBreakdownRes.rows.map(r => ({
      plan: r.plan,
      planName: getPlan(r.plan)?.name || r.plan,
      count: Number(r.count) || 0,
      revenueIdr: Number(r.revenue) || 0
    })),
    monthlySeries,
    orders: ordersRes.rows.map(o => ({
      orderId: o.order_id,
      plan: o.plan,
      planName: getPlan(o.plan)?.name || o.plan,
      amountIdr: Number(o.amount_idr) || 0,
      uniqueCode: Number(o.unique_code) || 0,
      payableAmountIdr: Number(o.payable_amount_idr) || Number(o.amount_idr) || 0,
      provider: o.provider,
      status: o.status,
      payerName: o.payer_name || '',
      payerNote: o.payer_note || '',
      proofImage: o.proof_image || '',
      adminNote: o.admin_note || '',
      paidAt: o.paid_at,
      reviewedAt: o.reviewed_at,
      createdAt: o.created_at,
      userId: o.user_id,
      userName: o.user_name || '',
      userEmail: o.user_email || ''
    })),
    activeMembers: membersRes.rows.map(m => ({
      id: m.id,
      userId: m.user_id,
      userName: m.user_name || '',
      userEmail: m.user_email || '',
      plan: m.plan,
      planName: getPlan(m.plan)?.name || m.plan,
      startsAt: m.starts_at,
      expiresAt: m.expires_at,
      orderId: m.order_id
    }))
  };
}

/**
 * Admin approves (ACC) or rejects a Manual QRIS payment order.
 */
async function adminReviewOrder({ adminUser, orderId, action, adminNote }) {
  await ensureAuthSchema();
  if (!orderId) throw new Error('orderId wajib diisi.');
  const cleanNote = String(adminNote || '').trim().slice(0, 300);

  if (action === 'approve') {
    const result = await activateSubscriptionForOrder(orderId, {
      manualQris: true,
      approvedBy: adminUser.email,
      approvedAt: new Date().toISOString(),
      adminNote: cleanNote || 'Pembayaran QRIS terverifikasi oleh Admin'
    });
    await db.query(
      `UPDATE payment_orders
       SET reviewed_by = $2, reviewed_at = NOW(), admin_note = $3
       WHERE order_id = $1`,
      [orderId, adminUser.id, cleanNote || 'Disetujui Admin']
    );
    return { success: true, action: 'approve', orderId, alreadyPaid: result.alreadyPaid };
  }

  if (action === 'reject') {
    const res = await db.query(
      `UPDATE payment_orders
       SET status = 'rejected',
           reviewed_by = $2,
           reviewed_at = NOW(),
           admin_note = $3,
           updated_at = NOW()
       WHERE order_id = $1 AND status <> 'paid'
       RETURNING order_id`,
      [orderId, adminUser.id, cleanNote || 'Bukti pembayaran tidak cocok / belum diterima']
    );
    if (!res.rows.length) {
      throw new Error('Order tidak ditemukan atau sudah disetujui sebelumnya.');
    }
    return { success: true, action: 'reject', orderId };
  }

  throw new Error('Action harus approve atau reject.');
}

/**
 * Admin manually grants / activates a subscription plan for a member email (e.g. via Discord/WA confirmation).
 */
async function adminManualGrant({ adminUser, email, planId, note }) {
  await ensureAuthSchema();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const plan = getPlan(planId);
  if (!cleanEmail) throw new Error('Email member wajib diisi.');
  if (!plan) throw new Error('Paket tidak valid.');

  const userRes = await db.query('SELECT id, email, name FROM users WHERE LOWER(email) = $1', [cleanEmail]);
  const member = userRes.rows[0];
  if (!member) {
    throw new Error(`Akun dengan email ${cleanEmail} belum terdaftar. Minta member daftar dulu di website.`);
  }

  const orderId = generateOrderId(plan.id, member.id);
  await db.query(
    `INSERT INTO payment_orders (order_id, user_id, plan, amount_idr, unique_code, payable_amount_idr, provider, status, payer_name, admin_note, reviewed_by, reviewed_at)
     VALUES ($1, $2, $3, $4, 0, $4, 'manual_admin', 'pending', $5, $6, $7, NOW())`,
    [orderId, member.id, plan.id, plan.priceIdr, member.name || member.email, note || 'Aktivasi manual oleh Admin', adminUser.id]
  );

  await activateSubscriptionForOrder(orderId, {
    manualGrant: true,
    grantedBy: adminUser.email,
    note: note || 'Manual grant'
  });

  return { success: true, orderId, memberEmail: member.email, planName: plan.name };
}

module.exports = {
  QRIS_IMAGE_PATH,
  QRIS_MERCHANT_NAME,
  createManualQrisOrder,
  submitPaymentProof,
  getAdminDashboardData,
  adminReviewOrder,
  adminManualGrant
};
