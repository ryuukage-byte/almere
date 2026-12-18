const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

process.on('uncaughtException', (err) => {
  console.error('⚠️ [Uncaught Exception]:', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('⚠️ [Unhandled Rejection]:', reason);
});

const http = require('http');
const fs = require('fs');
const db = require('../db/index.js');
const { calculatePortfolio } = require('../lib/portfolio_engine.js');
const { getMarketPrices } = require('../lib/price_feed.js');
const { getBitcoinMarkets, getMarketHistory } = require('../lib/polymarket_btc.js');
const { getSessionUser } = require('../lib/auth.js');
const { getUserEntitlements } = require('../lib/subscriptions.js');
const { sanitizeBitcoinMarketsForUser } = require('../lib/paywall_helpers.js');

// Unified API Router (identical to Vercel's single api/index.js serverless function)
const unifiedApiHandler = require('../api/index.js');

const PORT = process.env.PORT || 4173;
let dbConnected = false;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf'
};

const server = http.createServer(async (req, res) => {
  const urlParts = req.url.split('?');
  const reqPath = urlParts[0];
  const searchParams = new URLSearchParams(urlParts[1] || '');
  req.query = Object.fromEntries(searchParams.entries());

  // CORS headers (same-origin cookie-friendly)
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // --- UNIFIED API ROUTES (Auth, Payments, Admin, Research, Probability) ---
  if (
    reqPath.startsWith('/api/auth/') ||
    reqPath.startsWith('/api/payments/') ||
    reqPath.startsWith('/api/admin/') ||
    reqPath === '/api/research' ||
    reqPath.startsWith('/api/polymarket/')
  ) {
    return unifiedApiHandler(req, res);
  }

  // --- API ROUTE: /api/portfolio/summary ---
  if (reqPath === '/api/portfolio/summary') {
    try {
      if (dbConnected) {
        const summary = await calculatePortfolio();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(summary));
      } else {
        const staticPortfolioPath = path.join(__dirname, '..', 'data', 'portfolio.json');
        const raw = fs.readFileSync(staticPortfolioPath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(raw);
      }
    } catch (err) {
      console.error('Error calculating portfolio summary:', err.message);
      const staticPortfolioPath = path.join(__dirname, '..', 'data', 'portfolio.json');
      if (fs.existsSync(staticPortfolioPath)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(staticPortfolioPath, 'utf8'));
      } else {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
      }
    }
    return;
  }

  // --- API ROUTE: /api/portfolio/transactions ---
  if (reqPath === '/api/portfolio/transactions') {
    try {
      const txRes = await db.query(
        'SELECT id, reference_id, type, asset, quantity, rate_idr, amount_idr, total_received, tx_timestamp, status, created_at FROM transactions ORDER BY tx_timestamp DESC LIMIT 20'
      );
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ transactions: txRes.rows }));
    } catch (err) {
      console.error('Error fetching transactions:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // --- API ROUTE: /api/prices/live ---
  if (reqPath === '/api/prices/live') {
    try {
      const prices = await getMarketPrices();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(prices));
    } catch (err) {
      console.error('Error fetching live prices:', err);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // --- API ROUTE: /api/health ---
  if (reqPath === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'OK', dbConnected, uptime: process.uptime() }));
    return;
  }

  // --- PROTECT DIRECT ACCESS TO RAW RESEARCH JSON & PAID PDFS ON LOCAL SERVER ---
  const normalizedPath = path.normalize(reqPath).replace(/^[\\\/]+/, '');
  if (
    normalizedPath.startsWith('private') ||
    normalizedPath.startsWith('.env') ||
    normalizedPath.startsWith('.git') ||
    normalizedPath.startsWith('db') ||
    normalizedPath.startsWith('backend') ||
    normalizedPath.startsWith('lib') ||
    normalizedPath.startsWith('api') ||
    normalizedPath === 'data\\research_papers.json' ||
    normalizedPath === 'data/research_papers.json' ||
    normalizedPath === 'data\\polymarket_btc_cache.json' ||
    normalizedPath === 'data/polymarket_btc_cache.json' ||
    normalizedPath.includes('..')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  // Gate PDF downloads in assets/research/* behind active Research entitlement
  if (normalizedPath.startsWith('assets\\research') || normalizedPath.startsWith('assets/research')) {
    try {
      const user = await getSessionUser(req);
      const entitlements = await getUserEntitlements(user);
      if (!entitlements.hasResearch) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Akses PDF hanya tersedia untuk subscriber Research Pass atau All-Access Bundle.' }));
        return;
      }
    } catch {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
  }

  // --- STATIC FILE SERVING ---
  let filePathStr = reqPath === '/' ? '/index.html' : reqPath;
  if (reqPath === '/about' || reqPath === '/tentang') {
    filePathStr = '/about.html';
  } else if (
    reqPath === '/portfolio' ||
    reqPath === '/research' ||
    reqPath === '/riset' ||
    reqPath === '/probability' ||
    reqPath === '/community' ||
    reqPath === '/pricing' ||
    reqPath === '/subscribe' ||
    reqPath === '/admin'
  ) {
    filePathStr = '/index.html';
  }
  const filePath = path.join(__dirname, '..', filePathStr);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('500 Internal Server Error');
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`⚠️ [Port Conflict] Port ${PORT} sedang dipakai proses lain.`);
  } else {
    console.error('⚠️ [Server Error]:', err.message);
  }
});

process.on('SIGINT', () => {
  console.log('\n🛑 Menghentikan server secara aman...');
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});

// Start HTTP Server immediately, connect DB in background
async function startApp() {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`🚀 Almere & Co Server running at http://127.0.0.1:${PORT}`);
  });

  try {
    await db.initDatabase();
    dbConnected = true;
    console.log('✅ Connected to Neon PostgreSQL Database.');
  } catch (err) {
    console.warn(`⚠️ [Database Offline Fallback] Serving static portfolio.json (${err.message}).`);
  }
}

startApp();
