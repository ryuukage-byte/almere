const { getSessionUser } = require('../../lib/auth.js');
const { getAdminDashboardData } = require('../../lib/manual_qris.js');
const { sendJson } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user || user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Akses khusus Admin Almere & Co.' });
    }

    const data = await getAdminDashboardData();
    return sendJson(res, 200, data);
  } catch (err) {
    console.error('[Admin Overview Error]:', err.message);
    return sendJson(res, 500, { error: err.message || 'Gagal memuat dashboard admin.' });
  }
};
