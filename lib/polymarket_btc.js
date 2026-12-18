/**
 * Almere & Co — Polymarket Bitcoin-Only Probability Feed
 * Fetches live Bitcoin prediction markets from Polymarket Gamma API
 * and historical implied probability curves from Polymarket Data API v2.
 */

const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const DATA_API_BASE = 'https://data-api.polymarket.com/v2';

let eventsCache = {
  data: null,
  fetchedAt: 0,
  refreshing: null
};

const historyCache = new Map();
const EVENTS_TTL_MS = 20 * 1000; // 20s fresh TTL
const EVENTS_STALE_MS = 10 * 60 * 1000; // 10m stale-while-revalidate instant response
const HISTORY_TTL_MS = 30 * 1000; // 30s history cache

function safeJsonParse(value, fallback) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function isBitcoinOnlyText(text) {
  const s = String(text || '').toLowerCase();
  if (!/(bitcoin|\bbtc\b)/i.test(s)) return false;
  // Exclude noisy 5-minute / 15-minute ultra-short binary scalps so institutional markets shine
  if (/\b(up or down)\b.*\b(\d{1,2}:\d{2}\s*(am|pm)|5m|15m)\b/i.test(s)) return false;
  return true;
}

function parseTargetPrice(question, groupItemTitle) {
  const text = `${groupItemTitle || ''} ${question || ''}`;
  // Match $120,000 or $150k or ↑ 95,000 or ↓ 40,000
  const kMatch = text.match(/\$\s*(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) return Math.round(parseFloat(kMatch[1]) * 1000);

  const dollarMatch = text.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  if (dollarMatch) {
    const num = parseFloat(dollarMatch[1].replace(/,/g, ''));
    if (!isNaN(num) && num >= 1000) return Math.round(num);
  }

  const arrowMatch = text.match(/[↑↓]\s*([\d,]+)/);
  if (arrowMatch) {
    const num = parseFloat(arrowMatch[1].replace(/,/g, ''));
    if (!isNaN(num) && num >= 1000) return Math.round(num);
  }

  return null;
}

function detectDirection(question, groupItemTitle) {
  const combined = `${groupItemTitle || ''} ${question || ''}`.toLowerCase();
  if (combined.includes('↓') || /\b(dip|below|under|drop|fall|crash|less than)\b/.test(combined)) {
    return 'down';
  }
  if (combined.includes('↑') || /\b(reach|above|hit|over|exceed|all time high|ath|more than|surpass|≥|>=)\b/.test(combined)) {
    return 'up';
  }
  return 'event';
}

function buildCompactTargetLabel(market, eventTitle) {
  const q = (market.question || '').trim();
  const groupTitle = (market.groupItemTitle || '').trim();
  const price = parseTargetPrice(q, groupTitle);
  const dir = detectDirection(q, groupTitle);

  // Extract year or date suffix
  const yearMatch = q.match(/\b(202[6-9]|2030)\b/);
  const monthDayMatch = q.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}(?:-\d{1,2})?)/i);

  if (price) {
    const formattedPrice = `$${price.toLocaleString('en-US')}`;
    const symbol = dir === 'down' ? '≤' : '≥';
    if (monthDayMatch && /December|January|February|March|April|May|June|July|August|September|October|November/i.test(eventTitle || q)) {
      if (q.toLowerCase().includes('by december 31, 2026') || q.toLowerCase().includes('in 2026')) {
        return `BTC ${symbol} ${formattedPrice} in 2026`;
      }
      if (q.toLowerCase().includes('2027')) {
        return `BTC ${symbol} ${formattedPrice} by ${monthDayMatch[0]}, 2027`;
      }
      return `BTC ${symbol} ${formattedPrice} (${monthDayMatch[0]})`;
    }
    if (yearMatch) {
      return `BTC ${symbol} ${formattedPrice} in ${yearMatch[1]}`;
    }
    return `BTC ${symbol} ${formattedPrice}`;
  }

  return q.length > 52 ? q.slice(0, 49) + '...' : q;
}

/**
 * Fetches live active Bitcoin markets from Polymarket Gamma API.
 * Strictly Bitcoin-only.
 */
async function getBitcoinMarkets(forceRefresh = false) {
  const age = Date.now() - eventsCache.fetchedAt;
  if (!forceRefresh && eventsCache.data && age < EVENTS_TTL_MS) {
    return eventsCache.data;
  }

  // Stale-while-revalidate: answer instantly with cached data while refreshing in background
  if (!forceRefresh && eventsCache.data && age < EVENTS_STALE_MS) {
    if (!eventsCache.refreshing) {
      eventsCache.refreshing = fetchAndNormalizeBitcoinMarkets()
        .catch(err => console.warn('[Polymarket SWR Refresh]:', err.message))
        .finally(() => { eventsCache.refreshing = null; });
    }
    return eventsCache.data;
  }

  return fetchAndNormalizeBitcoinMarkets();
}

async function fetchAndNormalizeBitcoinMarkets() {

  const url = `${GAMMA_BASE}/events?active=true&closed=false&limit=80&tag_slug=bitcoin`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'AlmereCo-Research/2.0' },
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    throw new Error(`Polymarket Gamma API returned HTTP ${res.status}`);
  }

  const rawEvents = await res.json();
  if (!Array.isArray(rawEvents)) {
    throw new Error('Unexpected response format from Polymarket Gamma API');
  }

  const normalizedMarkets = [];
  const normalizedEvents = [];

  for (const ev of rawEvents) {
    if (!ev || ev.closed || !ev.active) continue;
    const evTitle = ev.title || '';
    if (!isBitcoinOnlyText(`${evTitle} ${ev.slug || ''}`)) continue;

    const evMarkets = [];
    const rawMarkets = Array.isArray(ev.markets) ? ev.markets : [];

    for (const m of rawMarkets) {
      if (!m || m.closed || !m.active) continue;
      const prices = safeJsonParse(m.outcomePrices, []);
      const clobIds = safeJsonParse(m.clobTokenIds, []);
      if (!prices.length || !clobIds.length) continue;

      const yesPrice = parseFloat(prices[0]);
      const noPrice = parseFloat(prices[1] !== undefined ? prices[1] : (1 - yesPrice));
      if (isNaN(yesPrice)) continue;

      const volume = parseFloat(m.volume || 0) || 0;
      const volume24hr = parseFloat(m.volume24hr || 0) || 0;
      const liquidity = parseFloat(m.liquidity || 0) || 0;
      const probPct = parseFloat((yesPrice * 100).toFixed(1));

      // Skip totally dead markets with 0 liquidity & 0 volume
      if (volume < 500 && liquidity < 100) continue;

      const direction = detectDirection(m.question, m.groupItemTitle);
      const targetPrice = parseTargetPrice(m.question, m.groupItemTitle);
      const shortLabel = buildCompactTargetLabel(m, evTitle);

      const oneWeekDelta = typeof m.oneWeekPriceChange === 'number'
        ? parseFloat((m.oneWeekPriceChange * 100).toFixed(1))
        : null;
      const oneDayDelta = typeof m.oneDayPriceChange === 'number'
        ? parseFloat((m.oneDayPriceChange * 100).toFixed(1))
        : null;
      const oneMonthDelta = typeof m.oneMonthPriceChange === 'number'
        ? parseFloat((m.oneMonthPriceChange * 100).toFixed(1))
        : null;

      const item = {
        id: String(m.id),
        tokenId: String(clobIds[0]),
        noTokenId: clobIds[1] ? String(clobIds[1]) : null,
        eventId: String(ev.id),
        eventTitle: evTitle,
        eventSlug: ev.slug || '',
        question: m.question || evTitle,
        groupItemTitle: m.groupItemTitle || '',
        shortLabel,
        direction,
        targetPrice,
        probability: probPct,
        noProbability: parseFloat((noPrice * 100).toFixed(1)),
        yesPrice: parseFloat(yesPrice.toFixed(4)),
        noPrice: parseFloat(noPrice.toFixed(4)),
        volume: Math.round(volume),
        volume24hr: Math.round(volume24hr),
        liquidity: Math.round(liquidity),
        oneDayChange: oneDayDelta,
        oneWeekChange: oneWeekDelta,
        oneMonthChange: oneMonthDelta,
        endDate: m.endDate || ev.endDate || null,
        polymarketUrl: ev.slug ? `https://polymarket.com/event/${ev.slug}` : 'https://polymarket.com/crypto/bitcoin'
      };

      evMarkets.push(item);
      normalizedMarkets.push(item);
    }

    if (evMarkets.length > 0) {
      normalizedEvents.push({
        id: String(ev.id),
        title: evTitle,
        slug: ev.slug || '',
        volume: Math.round(parseFloat(ev.volume || 0) || 0),
        volume24hr: Math.round(parseFloat(ev.volume24hr || 0) || 0),
        liquidity: Math.round(parseFloat(ev.liquidity || 0) || 0),
        endDate: ev.endDate || null,
        marketCount: evMarkets.length,
        polymarketUrl: ev.slug ? `https://polymarket.com/event/${ev.slug}` : 'https://polymarket.com/crypto/bitcoin'
      });
    }
  }

  // Sort markets: prioritize meaningful active probability (3% - 97%) and high volume
  normalizedMarkets.sort((a, b) => {
    const aMid = a.probability >= 3 && a.probability <= 97 ? 1 : 0;
    const bMid = b.probability >= 3 && b.probability <= 97 ? 1 : 0;
    if (aMid !== bMid) return bMid - aMid;
    return (b.volume24hr * 5 + b.volume) - (a.volume24hr * 5 + a.volume);
  });

  normalizedEvents.sort((a, b) => b.volume - a.volume);

  // Choose the best flagship default BTC market (active, mid-range probability, high volume, price target preferred)
  const flagship =
    normalizedMarkets.find(m => m.targetPrice && m.probability >= 10 && m.probability <= 92 && m.volume > 50000) ||
    normalizedMarkets.find(m => m.probability >= 5 && m.probability <= 95) ||
    normalizedMarkets[0] ||
    null;

  const payload = {
    source: 'Polymarket Live API',
    asset: 'BTC',
    fetchedAt: new Date().toISOString(),
    totalEvents: normalizedEvents.length,
    totalMarkets: normalizedMarkets.length,
    flagshipId: flagship ? flagship.id : null,
    events: normalizedEvents.slice(0, 15),
    markets: normalizedMarkets.slice(0, 60)
  };

  eventsCache = {
    data: payload,
    fetchedAt: Date.now()
  };

  return payload;
}

/**
 * Fetches probability time-series history for a specific Polymarket CLOB token_id
 * via Polymarket Data API v2.
 */
async function getMarketHistory(tokenId, range = '3M') {
  if (!tokenId) {
    throw new Error('token_id is required');
  }

  const cleanRange = String(range || '3M').toUpperCase();
  const cacheKey = `${tokenId}:${cleanRange}`;
  const cached = historyCache.get(cacheKey);
  if (cached && (Date.now() - cached.fetchedAt < HISTORY_TTL_MS)) {
    return cached.data;
  }

  // Always fetch 'max' or '1m' depending on requested window so we also accurately compute 7d & 30d key levels
  const apiInterval = (cleanRange === '1D' || cleanRange === '1W') ? '1m' : 'max';
  const url = `${DATA_API_BASE}/prices-history?token_id=${encodeURIComponent(tokenId)}&interval=${apiInterval}`;

  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'AlmereCo-Research/2.0' },
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    throw new Error(`Polymarket Data API v2 returned HTTP ${res.status}`);
  }

  const raw = await res.json();
  const series = Array.isArray(raw.data) ? raw.data : (Array.isArray(raw.history) ? raw.history : []);

  const allPoints = series
    .map(pt => ({
      t: Number(pt.timestamp || pt.t || 0),
      p: parseFloat(((Number(pt.price !== undefined ? pt.price : pt.p) || 0) * 100).toFixed(2))
    }))
    .filter(pt => pt.t > 0 && !isNaN(pt.p))
    .sort((a, b) => a.t - b.t);

  const nowSec = allPoints.length > 0 ? allPoints[allPoints.length - 1].t : Math.floor(Date.now() / 1000);

  // Compute key historical levels from full series
  const findClosest = (targetSec) => {
    if (!allPoints.length) return null;
    let best = allPoints[0];
    let minDiff = Math.abs(best.t - targetSec);
    for (const pt of allPoints) {
      const diff = Math.abs(pt.t - targetSec);
      if (diff < minDiff) {
        minDiff = diff;
        best = pt;
      }
    }
    return best ? parseFloat(best.p.toFixed(1)) : null;
  };

  const currentProb = allPoints.length ? parseFloat(allPoints[allPoints.length - 1].p.toFixed(1)) : null;
  const prob7dAgo = findClosest(nowSec - 7 * 86400);
  const prob30dAgo = findClosest(nowSec - 30 * 86400);

  // Filter by requested range window
  const rangeSeconds = {
    '1W': 7 * 86400,
    '1M': 30 * 86400,
    '3M': 90 * 86400,
    '6M': 180 * 86400,
    '1Y': 365 * 86400,
    'ALL': Infinity
  }[cleanRange] || 90 * 86400;

  let filtered = rangeSeconds === Infinity
    ? allPoints
    : allPoints.filter(pt => pt.t >= nowSec - rangeSeconds);

  if (filtered.length < 2 && allPoints.length >= 2) {
    filtered = allPoints;
  }

  // Downsample gently if more than 160 points for smooth responsive canvas rendering
  if (filtered.length > 160) {
    const step = (filtered.length - 1) / 159;
    const sampled = [];
    for (let i = 0; i < 160; i++) {
      sampled.push(filtered[Math.round(i * step)]);
    }
    filtered = sampled;
  }

  const payload = {
    tokenId,
    range: cleanRange,
    fetchedAt: new Date().toISOString(),
    keyLevels: {
      current: currentProb,
      ago7d: prob7dAgo,
      ago30d: prob30dAgo,
      change7d: (currentProb !== null && prob7dAgo !== null) ? parseFloat((currentProb - prob7dAgo).toFixed(1)) : null,
      change30d: (currentProb !== null && prob30dAgo !== null) ? parseFloat((currentProb - prob30dAgo).toFixed(1)) : null
    },
    points: filtered
  };

  historyCache.set(cacheKey, { data: payload, fetchedAt: Date.now() });
  return payload;
}

module.exports = {
  getBitcoinMarkets,
  getMarketHistory
};
