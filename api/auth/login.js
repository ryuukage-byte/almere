const { loginUser, setSessionCookie } = require('../../lib/auth.js');
const { getUserEntitlements, getUserOrders } = require('../../lib/subscriptions.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const user = await loginUser({
      email: body.email,
      password: body.password
    });
    setSessionCookie(res, user, req);
    const entitlements = await getUserEntitlements(user);
    const orders = await getUserOrders(user.id, 10);
    return sendJson(res, 200, { user, entitlements, orders });
  } catch (err) {
    return sendJson(res, 401, { error: err.message || 'Login gagal.' });
  }
};
