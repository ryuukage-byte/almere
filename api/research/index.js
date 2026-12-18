const fs = require('fs');
const path = require('path');
const { getSessionUser } = require('../../lib/auth.js');
const { getUserEntitlements } = require('../../lib/subscriptions.js');
const { sanitizeResearchPapersForUser } = require('../../lib/paywall_helpers.js');
const { sendJson, readJsonBody } = require('../../lib/http_helpers.js');

const RESEARCH_FILE = path.join(__dirname, '..', '..', 'data', 'research_papers.json');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    try {
      const user = await getSessionUser(req);
      const entitlements = await getUserEntitlements(user);
      const raw = fs.existsSync(RESEARCH_FILE)
        ? JSON.parse(fs.readFileSync(RESEARCH_FILE, 'utf8'))
        : [];
      const result = sanitizeResearchPapersForUser(raw, entitlements);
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
      let papers = [];
      if (fs.existsSync(RESEARCH_FILE)) {
        papers = JSON.parse(fs.readFileSync(RESEARCH_FILE, 'utf8'));
      }
      papers = papers.filter(p => p.id !== newPaper.id);
      papers.unshift(newPaper);
      fs.writeFileSync(RESEARCH_FILE, JSON.stringify(papers, null, 2), 'utf8');
      return sendJson(res, 200, { success: true, paper: newPaper });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
};
