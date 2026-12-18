const fs = require('fs');
const path = require('path');
const db = require('../../db/index.js');
const { getSessionUser } = require('../../lib/auth.js');
const { getUserEntitlements, ensureAuthSchema } = require('../../lib/subscriptions.js');
const { sanitizeResearchPapersForUser } = require('../../lib/paywall_helpers.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

// Static require guarantees Vercel Serverless bundles the baseline papers JSON
const bundledPapers = require('../../data/research_papers.json');
const RESEARCH_FILE = path.join(__dirname, '..', '..', 'data', 'research_papers.json');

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

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    try {
      const user = await getSessionUser(req);
      const entitlements = await getUserEntitlements(user);
      const allPapers = await loadAllPapers();
      const result = sanitizeResearchPapersForUser(allPapers, entitlements);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (req.method === 'POST') {
    try {
      const user = await getSessionUser(req);
      if (!user || user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Hanya akun Admin Almere & Co. yang dapat menerbitkan riset.' });
      }

      const newPaper = await readJsonBody(req);
      if (!newPaper || !newPaper.id || !newPaper.title) {
        return sendJson(res, 400, { error: 'Judul riset wajib diisi.' });
      }

      // Persist in Neon PostgreSQL so uploads work permanently on Vercel Serverless too
      await ensureAuthSchema();
      await db.query(
        `INSERT INTO research_papers (id, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        [String(newPaper.id), JSON.stringify(newPaper)]
      );

      // Best-effort write to local JSON when running locally (ignored on read-only Vercel fs)
      try {
        if (fs.existsSync(RESEARCH_FILE)) {
          let papers = JSON.parse(fs.readFileSync(RESEARCH_FILE, 'utf8'));
          papers = papers.filter(p => p.id !== newPaper.id);
          papers.unshift(newPaper);
          fs.writeFileSync(RESEARCH_FILE, JSON.stringify(papers, null, 2), 'utf8');
        }
      } catch (_) {}

      return sendJson(res, 200, { success: true, paper: newPaper });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
};
