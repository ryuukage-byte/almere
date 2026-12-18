const { getSessionUser } = require('../../lib/auth.js');
const { submitPaymentProof } = require('../../lib/manual_qris.js');
const { getUserOrders } = require('../../lib/subscriptions.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Silakan login terlebih dahulu.' });
    }

    const body = await readJsonBody(req);
    const result = await submitPaymentProof({
      user,
      orderId: body.orderId,
      payerName: body.payerName,
      payerNote: body.payerNote,
      proofImage: body.proofImage
    });

    const orders = await getUserOrders(user.id, 10);
    return sendJson(res, 200, { ...result, orders });
  } catch (err) {
    console.error('[Submit Proof Error]:', err.message);
    return sendJson(res, 400, { error: err.message || 'Gagal mengirim bukti pembayaran.' });
  }
};
