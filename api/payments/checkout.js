const { getSessionUser } = require('../../lib/auth.js');
const { createManualQrisOrder } = require('../../lib/manual_qris.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Silakan login atau daftar akun terlebih dahulu sebelum berlangganan.' });
    }

    const body = await readJsonBody(req);
    const planId = body.plan || body.planId;
    const checkout = await createManualQrisOrder({ user, planId });

    return sendJson(res, 200, checkout);
  } catch (err) {
    console.error('[Manual QRIS Checkout Error]:', err.message);
    return sendJson(res, 400, { error: err.message || 'Gagal membuat tagihan QRIS.' });
  }
};
