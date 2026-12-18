const { clearSessionCookie } = require('../../lib/auth.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  clearSessionCookie(res, req);
  return sendJson(res, 200, { success: true });
};
