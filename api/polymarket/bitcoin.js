const { getBitcoinMarkets } = require('../../lib/polymarket_btc.js');
const { getSessionUser } = require('../../lib/auth.js');
const { getUserEntitlements } = require('../../lib/subscriptions.js');
const { sanitizeBitcoinMarketsForUser } = require('../../lib/paywall_helpers.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status ? res.status(204).end() : (res.writeHead(204), res.end());
  }

  try {
    const user = await getSessionUser(req);
    const entitlements = await getUserEntitlements(user);
    const force = req.query && req.query.refresh === '1';
    const data = await getBitcoinMarkets(force);
    const gated = sanitizeBitcoinMarketsForUser(data, entitlements);
    return sendJson(res, 200, gated);
  } catch (err) {
    console.error('Bitcoin probability endpoint error:', err.message);
    return sendJson(res, 502, { error: err.message });
  }
};
