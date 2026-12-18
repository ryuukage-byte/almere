const { verifyMayarWebhookRequest, resolveOrderIdFromMayarWebhook } = require('../../lib/mayar.js');
const { verifyMidtransSignature } = require('../../lib/midtrans.js');
const { activateSubscriptionForOrder, updateOrderStatus } = require('../../lib/subscriptions.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

/**
 * Unified Payment Webhook Listener (Primary: Mayar.id | Optional: Midtrans)
 *
 * Mayar Dashboard -> Integration -> Webhook URL:
 *   https://almereandco.com/api/payments/webhook?token=YOUR_MAYAR_WEBHOOK_TOKEN
 */
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const payload = await readJsonBody(req);

    // Detect Midtrans payload if signature_key is present
    if (payload && payload.signature_key && payload.order_id) {
      if (!verifyMidtransSignature(payload)) {
        return sendJson(res, 403, { error: 'Invalid Midtrans signature' });
      }
      const orderId = payload.order_id;
      const txStatus = String(payload.transaction_status || '').toLowerCase();
      const fraudStatus = String(payload.fraud_status || 'accept').toLowerCase();
      if (txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus === 'accept')) {
        const result = await activateSubscriptionForOrder(orderId, payload);
        return sendJson(res, 200, { received: true, activated: true, alreadyPaid: result.alreadyPaid });
      }
      if (txStatus === 'expire') await updateOrderStatus(orderId, 'expired', payload);
      else if (['cancel', 'deny', 'failure'].includes(txStatus)) await updateOrderStatus(orderId, 'failed', payload);
      return sendJson(res, 200, { received: true, status: txStatus });
    }

    // Primary: Mayar.id Webhook
    if (!verifyMayarWebhookRequest(req)) {
      console.warn('[Mayar Webhook] Invalid or missing webhook token rejected.');
      return sendJson(res, 403, { error: 'Invalid webhook token' });
    }

    const eventName = String(payload?.event || payload?.['event.received'] || '').toLowerCase();
    const data = payload?.data || payload || {};
    const isPaidEvent =
      eventName === 'payment.received' ||
      data.status === true ||
      String(data.status || '').toUpperCase() === 'SUCCESS' ||
      String(data.transactionStatus || '').toLowerCase() === 'paid';

    if (!isPaidEvent) {
      return sendJson(res, 200, { received: true, ignoredEvent: eventName || 'non-paid' });
    }

    const orderId = await resolveOrderIdFromMayarWebhook(payload);
    if (!orderId) {
      console.warn('[Mayar Webhook] Could not match orderId for payload:', JSON.stringify(payload).slice(0, 300));
      return sendJson(res, 200, { received: true, matched: false });
    }

    const result = await activateSubscriptionForOrder(orderId, payload);
    return sendJson(res, 200, {
      received: true,
      matched: true,
      orderId,
      activated: true,
      alreadyPaid: result.alreadyPaid
    });
  } catch (err) {
    console.error('[Payment Webhook Error]:', err.message);
    return sendJson(res, 500, { error: err.message });
  }
};
