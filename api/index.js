/**
 * Almere & Co — Unified Serverless API Router (Single Vercel Function)
 * Handles Auth, Manual QRIS Checkout, Admin Command Center, Soft-Paywalled Research & Live BTC Probability.
 * Kept as a single Serverless Function so deployments always stay well within Vercel Hobby's 12-function limit.
 */

const fs = require('fs');
const path = require('path');
const db = require('../db/index.js');
const { registerUser, loginUser, getSessionUser, setSessionCookie, clearSessionCookie } = require('../lib/auth.js');
const { getAllPlans, getUserEntitlements, getUserOrders, ensureAuthSchema } = require('../lib/subscriptions.js');
const {
  QRIS_IMAGE_PATH,
  QRIS_MERCHANT_NAME,
  createManualQrisOrder,
  submitPaymentProof,
  getAdminDashboardData,
  adminReviewOrder,
  adminManualGrant
} = require('../lib/manual_qris.js');
const { getBitcoinMarkets, getMarketHistory } = require('../lib/polymarket_btc.js');
const { sanitizeResearchPapersForUser, sanitizeBitcoinMarketsForUser } = require('../lib/paywall_helpers.js');
const { sendJson, readJsonBody } = require('../lib/http_helpers.js');

// Static require guarantees Vercel Serverless bundles baseline data files
const bundledPapers = require('../data/research_papers.json');
const bundledBtcCache = require('../data/polymarket_btc_cache.json');
const RESEARCH_FILE = path.join(__dirname, '..', 'data', 'research_papers.json');

async function loadAllPapers() {
  let staticPapers = bundledPapers;
  try {
    if (fs.existsSync(RESEARCH_FILE)) {
      staticPapers = JSON.parse(fs.readFileSync(RESEARCH_FILE, 'utf8'));
    }
  } catch (_) {}

  let dbPapers = [];
  try {
    await ensureAuthSchema();
    const res = await db.query('SELECT payload FROM research_papers ORDER BY updated_at DESC');
    dbPapers = (res.rows || []).map(r => r.payload).filter(Boolean);
  } catch (_) {}

  const merged = new Map();
  [...dbPapers, ...(Array.isArray(staticPapers) ? staticPapers : [])].forEach(p => {
    if (p && p.id && !merged.has(p.id)) merged.set(p.id, p);
  });
  return Array.from(merged.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

function parseRoute(req) {
  const rawUrl = req.url || '/';
  const [rawPath, queryStr = ''] = rawUrl.split('?');
  const searchParams = new URLSearchParams(queryStr);
  const query = { ...Object.fromEntries(searchParams.entries()), ...(req.query || {}) };

  // Support Vercel rewrite passing original path or req.url directly
  let pathname = rawPath.replace(/\/+$/, '') || '/';
  if (pathname === '/api/index' || pathname === '/api/index.js') {
    if (query.__path) {
      pathname = '/api/' + String(query.__path).replace(/^\/+/, '');
    }
  }
  return { pathname, query };
}

module.exports = async function apiHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return typeof res.status === 'function' ? res.status(204).end() : (res.writeHead(204), res.end());
  }

  const { pathname, query } = parseRoute(req);

  try {
    // --- HEALTH ---
    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'OK',
        hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
        uptime: process.uptime()
      });
    }

    // --- AUTH: REGISTER ---
    if (pathname === '/api/auth/register') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      try {
        const body = await readJsonBody(req);
        const user = await registerUser({ email: body.email, password: body.password, name: body.name });
        setSessionCookie(res, user, req);
        const entitlements = await getUserEntitlements(user);
        return sendJson(res, 201, { user, entitlements, orders: [] });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Registrasi gagal.' });
      }
    }

    // --- AUTH: LOGIN ---
    if (pathname === '/api/auth/login') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      try {
        const body = await readJsonBody(req);
        const user = await loginUser({ email: body.email, password: body.password });
        setSessionCookie(res, user, req);
        const entitlements = await getUserEntitlements(user);
        const orders = await getUserOrders(user.id, 10);
        return sendJson(res, 200, { user, entitlements, orders });
      } catch (err) {
        return sendJson(res, 401, { error: err.message || 'Login gagal.' });
      }
    }

    // --- AUTH: LOGOUT ---
    if (pathname === '/api/auth/logout') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      clearSessionCookie(res, req);
      return sendJson(res, 200, { success: true });
    }

    // --- AUTH: ME ---
    if (pathname === '/api/auth/me') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      try {
        const user = await getSessionUser(req);
        if (!user) {
          return sendJson(res, 200, {
            authenticated: false,
            user: null,
            entitlements: await getUserEntitlements(null),
            orders: []
          });
        }
        const entitlements = await getUserEntitlements(user);
        const orders = await getUserOrders(user.id, 10);
        return sendJson(res, 200, { authenticated: true, user, entitlements, orders });
      } catch (err) {
        return sendJson(res, 200, {
          authenticated: false,
          user: null,
          entitlements: { isAdmin: false, hasResearch: false, hasProbability: false, activeSubscriptions: [] },
          orders: [],
          warning: err.message
        });
      }
    }

    // --- PAYMENTS: CONFIG ---
    if (pathname === '/api/payments/config') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      return sendJson(res, 200, {
        provider: 'manual_qris',
        mode: 'manual_qris',
        configured: true,
        qrisImageUrl: QRIS_IMAGE_PATH,
        merchantName: QRIS_MERCHANT_NAME,
        plans: getAllPlans()
      });
    }

    // --- PAYMENTS: CHECKOUT (Manual QRIS DANA Bisnis) ---
    if (pathname === '/api/payments/checkout') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const user = await getSessionUser(req);
      if (!user) return sendJson(res, 401, { error: 'Silakan login atau daftar akun terlebih dahulu.' });
      try {
        const body = await readJsonBody(req);
        const checkout = await createManualQrisOrder({ user, planId: body.plan || body.planId });
        return sendJson(res, 200, checkout);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Gagal membuat tagihan QRIS.' });
      }
    }

    // --- PAYMENTS: SUBMIT PROOF ---
    if (pathname === '/api/payments/submit-proof') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const user = await getSessionUser(req);
      if (!user) return sendJson(res, 401, { error: 'Silakan login terlebih dahulu.' });
      try {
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
        return sendJson(res, 400, { error: err.message || 'Gagal mengirim bukti pembayaran.' });
      }
    }

    // --- ADMIN: OVERVIEW ---
    if (pathname === '/api/admin/overview') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
      const user = await getSessionUser(req);
      if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Akses khusus Admin Almere & Co.' });
      const data = await getAdminDashboardData();
      return sendJson(res, 200, data);
    }

    // --- ADMIN: REVIEW (ACC / REJECT) ---
    if (pathname === '/api/admin/review') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const user = await getSessionUser(req);
      if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Akses khusus Admin Almere & Co.' });
      try {
        const body = await readJsonBody(req);
        const result = await adminReviewOrder({
          adminUser: user,
          orderId: body.orderId,
          action: body.action,
          adminNote: body.adminNote
        });
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    // --- ADMIN: MANUAL GRANT ---
    if (pathname === '/api/admin/grant') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const user = await getSessionUser(req);
      if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Akses khusus Admin Almere & Co.' });
      try {
        const body = await readJsonBody(req);
        const result = await adminManualGrant({
          adminUser: user,
          email: body.email,
          planId: body.planId,
          note: body.note
        });
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    // --- RESEARCH (Server-Side Soft Paywall + Admin Publish) ---
    if (pathname === '/api/research') {
      if (req.method === 'GET') {
        const user = await getSessionUser(req);
        const entitlements = await getUserEntitlements(user);
        const allPapers = await loadAllPapers();
        return sendJson(res, 200, sanitizeResearchPapersForUser(allPapers, entitlements));
      }
      if (req.method === 'POST') {
        const user = await getSessionUser(req);
        if (!user || user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Hanya akun Admin Almere & Co. yang dapat menerbitkan riset.' });
        }
        const newPaper = await readJsonBody(req);
        if (!newPaper || !newPaper.id || !newPaper.title) {
          return sendJson(res, 400, { error: 'Judul riset wajib diisi.' });
        }
        await ensureAuthSchema();
        await db.query(
          `INSERT INTO research_papers (id, payload, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          [String(newPaper.id), JSON.stringify(newPaper)]
        );
        try {
          if (fs.existsSync(RESEARCH_FILE)) {
            let papers = JSON.parse(fs.readFileSync(RESEARCH_FILE, 'utf8'));
            papers = papers.filter(p => p.id !== newPaper.id);
            papers.unshift(newPaper);
            fs.writeFileSync(RESEARCH_FILE, JSON.stringify(papers, null, 2), 'utf8');
          }
        } catch (_) {}
        return sendJson(res, 200, { success: true, paper: newPaper });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    // --- BITCOIN PROBABILITY: MARKETS (Server-Side Soft Paywall) ---
    if (pathname === '/api/polymarket/bitcoin') {
      const user = await getSessionUser(req);
      const entitlements = await getUserEntitlements(user);
      const force = query.refresh === '1';
      let data;
      try {
        data = await getBitcoinMarkets(force);
      } catch (_) {
        data = bundledBtcCache;
      }
      return sendJson(res, 200, sanitizeBitcoinMarketsForUser(data, entitlements));
    }

    // --- BITCOIN PROBABILITY: HISTORY (Subscriber Only) ---
    if (pathname === '/api/polymarket/history') {
      const user = await getSessionUser(req);
      const entitlements = await getUserEntitlements(user);
      if (!entitlements.hasProbability) {
        return sendJson(res, 402, {
          locked: true,
          requiredPlans: ['probability_weekly', 'bundle_monthly'],
          error: 'Berlangganan Probability Pass atau All-Access Bundle untuk membuka data historis.'
        });
      }
      const tokenId = query.token_id || query.tokenId;
      const range = query.range || '3M';
      if (!tokenId) return sendJson(res, 400, { error: 'token_id query parameter is required' });
      const data = await getMarketHistory(tokenId, range);
      return sendJson(res, 200, data);
    }

    return sendJson(res, 404, { error: `API route not found: ${pathname}` });
  } catch (err) {
    console.error('[API Error]:', pathname, err.message);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
};
