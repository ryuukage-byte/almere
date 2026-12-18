const { getSessionUser } = require('../../lib/auth.js');
const { adminReviewOrder } = require('../../lib/manual_qris.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user || user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Akses khusus Admin Almere & Co.' });
    }

    const body = await readJsonBody(req);
    const result = await adminReviewOrder({
      adminUser: user,
      orderId: body.orderId,
      action: body.action,
      adminNote: body.adminNote
    });

    return sendJson(res, 200, result);
  } catch (err) {
    console.error('[Admin Review Error]:', err.message);
    return sendJson(res, 400, { error: err.message || 'Gagal memproses review order.' });
  }
};
