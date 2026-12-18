const { getMarketHistory } = require('../../lib/polymarket_btc.js');
const { getSessionUser } = require('../../lib/auth.js');
const { getUserEntitlements } = require('../../lib/subscriptions.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status ? res.status(204).end() : (res.writeHead(204), res.end());
  }

  try {
    const user = await getSessionUser(req);
    const entitlements = await getUserEntitlements(user);
    if (!entitlements.hasProbability) {
      return sendJson(res, 402, {
        locked: true,
        requiredPlans: ['probability_weekly', 'bundle_monthly'],
        error: 'Berlangganan Probability Pass atau All-Access Bundle untuk membuka data historis.'
      });
    }

    const tokenId = req.query && (req.query.token_id || req.query.tokenId);
    const range = (req.query && req.query.range) || '3M';
    if (!tokenId) {
      return sendJson(res, 400, { error: 'token_id query parameter is required' });
    }
    const data = await getMarketHistory(tokenId, range);
    return sendJson(res, 200, data);
  } catch (err) {
    console.error('Bitcoin probability history error:', err.message);
    return sendJson(res, 502, { error: err.message });
  }
};
