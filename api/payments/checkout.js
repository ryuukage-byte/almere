const { getSessionUser } = require('../../lib/auth.js');
const { createMayarCheckoutOrder } = require('../../lib/mayar.js');
const { createCheckoutOrder: createMidtransCheckoutOrder } = require('../../lib/midtrans.js');
const { sendJson, readJsonBody, getBaseUrl } = require('../../lib/http_helpers.js');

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
    const provider = String(process.env.PAYMENT_PROVIDER || 'mayar').toLowerCase();

    const checkout = provider === 'midtrans'
      ? await createMidtransCheckoutOrder({ user, planId, baseUrl: getBaseUrl(req) })
      : await createMayarCheckoutOrder({ user, planId, baseUrl: getBaseUrl(req), mobile: body.mobile });

    return sendJson(res, 200, checkout);
  } catch (err) {
    console.error('[Checkout Error]:', err.message);
    return sendJson(res, 400, { error: err.message || 'Gagal memproses checkout.' });
  }
};
