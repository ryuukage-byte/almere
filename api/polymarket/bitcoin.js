const { getBitcoinMarkets } = require('../../lib/polymarket_btc.js');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const force = req.query && req.query.refresh === '1';
    const data = await getBitcoinMarkets(force);
    return res.status(200).json(data);
  } catch (err) {
    console.error('Polymarket BTC endpoint error:', err.message);
    return res.status(502).json({ error: err.message });
  }
};
