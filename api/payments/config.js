const { getAllPlans } = require('../../lib/subscriptions.js');
const { QRIS_IMAGE_PATH, QRIS_MERCHANT_NAME } = require('../../lib/manual_qris.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  return sendJson(res, 200, {
    provider: 'manual_qris',
    mode: 'manual_qris',
    configured: true,
    qrisImageUrl: QRIS_IMAGE_PATH,
    merchantName: QRIS_MERCHANT_NAME,
    plans: getAllPlans()
  });
};
