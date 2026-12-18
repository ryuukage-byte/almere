const { getSessionUser } = require('../../lib/auth.js');
const { adminManualGrant } = require('../../lib/manual_qris.js');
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
    const result = await adminManualGrant({
      adminUser: user,
      email: body.email,
      planId: body.planId,
      note: body.note
    });

    return sendJson(res, 200, result);
  } catch (err) {
    console.error('[Admin Grant Error]:', err.message);
    return sendJson(res, 400, { error: err.message || 'Gagal mengaktifkan paket manual.' });
  }
};
