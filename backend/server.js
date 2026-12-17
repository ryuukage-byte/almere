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

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // --- API ROUTE: /api/polymarket/bitcoin ---
  if (reqPath === '/api/polymarket/bitcoin') {
    try {
      const searchParams = new URLSearchParams(urlParts[1] || '');
      const force = searchParams.get('refresh') === '1';
      const data = await getBitcoinMarkets(force);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    } catch (err) {
      console.error('Error fetching Polymarket Bitcoin markets:', err.message);
      // Fallback to cached snapshot if available
      const cachePath = path.join(__dirname, '..', 'data', 'polymarket_btc_cache.json');
      if (fs.existsSync(cachePath)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(cachePath, 'utf8'));
      } else {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
      }
    }
    return;
  }

  // --- API ROUTE: /api/polymarket/history ---
  if (reqPath === '/api/polymarket/history') {
    try {
      const searchParams = new URLSearchParams(urlParts[1] || '');
      const tokenId = searchParams.get('token_id') || searchParams.get('tokenId');
      const range = searchParams.get('range') || '3M';
      if (!tokenId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'token_id query parameter is required' }));
        return;
      }
      const data = await getMarketHistory(tokenId, range);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    } catch (err) {
      console.error('Error fetching Polymarket history:', err.message);
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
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
    res.end(JSON.stringify({ status: 'OK', uptime: process.uptime() }));
    return;
  }

  // --- API ROUTE: /api/research ---
  if (reqPath === '/api/research') {
    const researchFilePath = path.join(__dirname, '..', 'data', 'research_papers.json');
    if (req.method === 'GET') {
      try {
        const raw = fs.readFileSync(researchFilePath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(raw);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    } else if (req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const newPaper = JSON.parse(body);
          let papers = [];
          if (fs.existsSync(researchFilePath)) {
            papers = JSON.parse(fs.readFileSync(researchFilePath, 'utf8'));
          }
          // Avoid duplicate ID
          papers = papers.filter(p => p.id !== newPaper.id);
          papers.unshift(newPaper);
          fs.writeFileSync(researchFilePath, JSON.stringify(papers, null, 2), 'utf8');
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: true, paper: newPaper }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }
  }

  // --- STATIC FILE SERVING ---
  const normalizedPath = path.normalize(reqPath).replace(/^[\\\/]+/, '');
  if (
    normalizedPath.startsWith('private') ||
    normalizedPath.startsWith('.env') ||
    normalizedPath.startsWith('.git') ||
    normalizedPath.startsWith('db') ||
    normalizedPath.startsWith('backend') ||
    normalizedPath.includes('..')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  let filePathStr = reqPath === '/' ? '/index.html' : reqPath;
  if (reqPath === '/about' || reqPath === '/tentang') {
    filePathStr = '/about.html';
  } else if (
    reqPath === '/portfolio' ||
    reqPath === '/research' ||
    reqPath === '/riset' ||
    reqPath === '/probability' ||
    reqPath === '/community'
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

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Menghentikan server secara aman...');
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});

// Startup sequence: Start HTTP Server immediately, connect DB in background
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
