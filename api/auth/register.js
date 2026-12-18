const { registerUser, setSessionCookie } = require('../../lib/auth.js');
const { getUserEntitlements } = require('../../lib/subscriptions.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const user = await registerUser({
      email: body.email,
      password: body.password,
      name: body.name
    });
    setSessionCookie(res, user, req);
    const entitlements = await getUserEntitlements(user);
    return sendJson(res, 201, { user, entitlements });
  } catch (err) {
    return sendJson(res, 400, { error: err.message || 'Registrasi gagal.' });
  }
};
