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

  // Soft Paywall: expose 1 flagship teaser target + 3 blurred preview teasers
  const flagship =
    payload.markets.find(m => m.id === payload.flagshipId) ||
    payload.markets[0];

  const previewTeasers = payload.markets.slice(0, 4).map((m, idx) => ({
    id: m.id,
    shortLabel: idx === 0 ? m.shortLabel : `BTC ${m.direction === 'down' ? '≤' : '≥'} $•••,•••`,
    eventTitle: idx === 0 ? m.eventTitle : 'Subscriber-Only Bitcoin Market',
    question: idx === 0 ? m.question : 'Upgrade to Probability Pass or All-Access Bundle to inspect live targets.',
    direction: m.direction,
    probability: idx === 0 ? m.probability : 50.0,
    noProbability: idx === 0 ? m.noProbability : 50.0,
    yesPrice: idx === 0 ? m.yesPrice : 0.5,
    noPrice: idx === 0 ? m.noPrice : 0.5,
    volume: idx === 0 ? m.volume : 0,
    volume24hr: 0,
    liquidity: 0,
    oneWeekChange: idx === 0 ? m.oneWeekChange : null,
    endDate: idx === 0 ? m.endDate : null,
    locked: true
  }));

  return {
    source: 'Live Bitcoin Feed',
    asset: 'BTC',
    fetchedAt: payload.fetchedAt,
    totalEvents: payload.totalEvents,
    totalMarkets: payload.totalMarkets,
    flagshipId: flagship ? flagship.id : null,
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
