const db = require('../../db/index.js');
const { getSessionUser } = require('../../lib/auth.js');
const { getMayarConfig } = require('../../lib/mayar.js');
const { getMidtransConfig } = require('../../lib/midtrans.js');
const { activateSubscriptionForOrder, getUserEntitlements, getUserOrders } = require('../../lib/subscriptions.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

/**
 * Built-in QRIS Sandbox Simulator Endpoint.
 * Strictly disabled whenever live Mayar or Midtrans API keys are configured.
 */
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const provider = String(process.env.PAYMENT_PROVIDER || 'mayar').toLowerCase();
  const isLiveConfigured = provider === 'midtrans'
    ? getMidtransConfig().configured
    : getMayarConfig().configured;

  if (isLiveConfigured) {
    return sendJson(res, 403, { error: 'Simulator disabled because live payment API keys are configured.' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }

    const body = await readJsonBody(req);
    const orderId = body.orderId;
    if (!orderId) {
      return sendJson(res, 400, { error: 'orderId is required' });
    }

    // Verify order belongs to this user and is a demo order
    const check = await db.query(
      'SELECT user_id, provider FROM payment_orders WHERE order_id = $1',
      [orderId]
    );
    const row = check.rows[0];
    if (!row || row.user_id !== user.id || !['mayar_demo', 'midtrans_demo'].includes(row.provider)) {
      return sendJson(res, 403, { error: 'Order tidak valid untuk simulasi.' });
    }

    await activateSubscriptionForOrder(orderId, {
      simulated: true,
      event: 'payment.received',
      payment_type: 'qris_sandbox',
      settled_at: new Date().toISOString()
    });

    const entitlements = await getUserEntitlements(user);
    const orders = await getUserOrders(user.id, 10);
    return sendJson(res, 200, { success: true, orderId, entitlements, orders });
  } catch (err) {
    console.error('[Simulate Payment Error]:', err.message);
    return sendJson(res, 400, { error: err.message });
  }
};
