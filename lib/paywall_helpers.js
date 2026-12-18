/**
 * Server-Side Soft Paywall Sanitizers for Research & Bitcoin Probability Data.
 * Ensures paid content (full paper sections, PDF links, full BTC market list & history)
 * is NEVER sent over the wire to unauthenticated or non-subscribed clients.
 */

function sanitizeResearchPapersForUser(papers, entitlements) {
  const unlocked = Boolean(entitlements && entitlements.hasResearch);
  const list = Array.isArray(papers) ? papers : [];

  if (unlocked) {
    return {
      locked: false,
      papers: list.map(p => ({ ...p, locked: false }))
    };
  }

  return {
    locked: true,
    requiredPlans: ['research_weekly', 'bundle_monthly'],
    papers: list.map(p => ({
      id: p.id,
      slug: p.slug || p.id,
      title: p.title,
      subtitle: p.subtitle || '',
      category: p.category || 'Macro',
      date: p.date || '',
      publication_date: p.publication_date || '',
      timestamp: p.timestamp || 0,
      readTime: p.readTime || '8 min read',
      author: p.author || 'Almere Research Team',
      abstract: p.abstract || '',
      coverImage: p.coverImage || '',
      sectionCount: Array.isArray(p.sections) ? p.sections.length : 0,
      takeawayCount: Array.isArray(p.keyTakeaways) ? p.keyTakeaways.length : 0,
      hasPdf: Boolean(p.pdfUrl),
      locked: true
    }))
  };
}

function sanitizeBitcoinMarketsForUser(payload, entitlements) {
  const unlocked = Boolean(entitlements && entitlements.hasProbability);
  if (!payload || !Array.isArray(payload.markets)) return payload;

  if (unlocked) {
    return {
      ...payload,
      locked: false
    };
  }

  // Soft Paywall: redact all real probabilities & target labels over the wire for non-subscribers
  const previewTeasers = payload.markets.slice(0, 4).map((m, idx) => ({
    id: `locked-${idx}`,
    shortLabel: `BTC ${m.direction === 'down' ? '≤' : '≥'} $•••,•••`,
    eventTitle: 'Subscriber-Only Bitcoin Market',
    question: 'Berlangganan Probability Pass atau All-Access Bundle untuk melihat seluruh data probabilitas Bitcoin live.',
    direction: m.direction,
    probability: idx === 0 ? 64.2 : (idx === 1 ? 38.5 : (idx === 2 ? 21.4 : 12.8)),
    noProbability: 50.0,
    yesPrice: 0.5,
    noPrice: 0.5,
    volume: 0,
    volume24hr: 0,
    liquidity: 0,
    oneWeekChange: idx === 0 ? 2.4 : null,
    endDate: null,
    locked: true
  }));

  return {
    source: 'Live Bitcoin Feed',
    asset: 'BTC',
    fetchedAt: payload.fetchedAt,
    totalEvents: payload.totalEvents,
    totalMarkets: payload.totalMarkets,
    flagshipId: previewTeasers[0]?.id || null,
    locked: true,
    requiredPlans: ['probability_weekly', 'bundle_monthly'],
    events: [],
    markets: previewTeasers
  };
}

module.exports = {
  sanitizeResearchPapersForUser,
  sanitizeBitcoinMarketsForUser
};
