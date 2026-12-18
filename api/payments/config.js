const { getAllPlans } = require('../../lib/subscriptions.js');
const { getMayarConfig } = require('../../lib/mayar.js');
const { getMidtransConfig } = require('../../lib/midtrans.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const preferred = String(process.env.PAYMENT_PROVIDER || 'mayar').toLowerCase();
  if (preferred === 'midtrans') {
    const cfg = getMidtransConfig();
    return sendJson(res, 200, {
      provider: 'midtrans',
      mode: cfg.mode,
      configured: cfg.configured,
      clientKey: cfg.clientKey,
      snapJsUrl: cfg.configured ? cfg.snapJsUrl : null,
      plans: getAllPlans()
    });
  }

  const cfg = getMayarConfig();
  return sendJson(res, 200, {
    provider: 'mayar',
    mode: cfg.mode,
    configured: cfg.configured,
    clientKey: '',
    snapJsUrl: null,
    plans: getAllPlans()
  });
};
