const { getMarketHistory } = require('../../lib/polymarket_btc.js');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const tokenId = req.query && (req.query.token_id || req.query.tokenId);
    const range = (req.query && req.query.range) || '3M';
    if (!tokenId) {
      return res.status(400).json({ error: 'token_id query parameter is required' });
    }
    const data = await getMarketHistory(tokenId, range);
    return res.status(200).json(data);
  } catch (err) {
    console.error('Polymarket history endpoint error:', err.message);
    return res.status(502).json({ error: err.message });
  }
};
