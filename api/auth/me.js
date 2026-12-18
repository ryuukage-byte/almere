const { getSessionUser } = require('../../lib/auth.js');
const { getUserEntitlements, getUserOrders } = require('../../lib/subscriptions.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 200, {
        authenticated: false,
        user: null,
        entitlements: await getUserEntitlements(null),
        orders: []
      });
    }
    const entitlements = await getUserEntitlements(user);
    const orders = await getUserOrders(user.id, 10);
    return sendJson(res, 200, {
      authenticated: true,
      user,
      entitlements,
      orders
    });
  } catch (err) {
    return sendJson(res, 200, {
      authenticated: false,
      user: null,
      entitlements: {
        isAdmin: false,
        hasResearch: false,
        hasProbability: false,
        activeSubscriptions: []
      },
      orders: [],
      warning: err.message
    });
  }
};
