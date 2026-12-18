/**
 * ALMERE & CO. — Unified Institutional Web Application (v3.0)
 * Powers Home, Portfolio, Research (+ Upload Studio), Polymarket Bitcoin Probability, & Community.
 */

(function () {
  'use strict';

  // =========================================================================
  // 1. GLOBAL STATE
  // =========================================================================
  const state = {
    activeView: 'portfolio', // Default or routed via path/hash
    currency: 'IDR',         // 'IDR' (default matching SS2) | 'USD'
    usdIdrRate: 18412,
    livePrices: { BTC: 0, HYPE: 0 },

    // Portfolio
    portfolio: null,
    pfRange: '1Y',
    pfTxFilter: 'ALL',
    pfChartSeries: [],

    // Research
    papers: [],
    researchLocked: true,
    researchCat: 'All',
    researchShowAll: false,
    openPaperId: null,

    // Probability (Bitcoin Only)
    btcMarkets: [],
    btcEvents: [],
    probLocked: true,
    selectedMarket: null,
    probRange: '3M',
    probHistory: null,
    probDirFilter: 'all',
    pickerDirFilter: 'all',
    pickerSearch: '',

    // Auth & Membership
    user: null,
    entitlements: {
      isAdmin: false,
      hasResearch: false,
      hasProbability: false,
      researchExpiresAt: null,
      probabilityExpiresAt: null,
      activeSubscriptions: []
    },
    orders: [],
    paymentConfig: null,
    authMode: 'login',
    pendingPlanId: null,
    activeQrisOrder: null,
    proofDataUrl: '',
    adminData: null,
    adminTab: 'waiting'
  };

  const DISCORD_URL = 'https://discord.gg/qMZsw34Qby';

  const COMMUNITY_DISCUSSIONS = [
    {
      id: 'fed-caution-markets',
      category: 'Macro',
      title: "Fed Signals Caution, What's Next for Markets?",
      comments: 324,
      views: '12.4K',
      timeAgo: '2h ago',
      image: 'assets/card-fed.jpg',
      channel: '#macro-research',
      summary: 'Diskusi mendalam mengenai implikasi sikap hawkish-cautious Federal Reserve terhadap likuiditas dolar AS, yield Treasury 10-tahun, dan aliran modal institusional ke aset berisiko.'
    },
    {
      id: 'btc-2027-bull-or-correction',
      category: 'Crypto',
      title: 'Bitcoin in 2027: Bull Run or Another Correction?',
      comments: 287,
      views: '10.1K',
      timeAgo: '5h ago',
      image: 'assets/card-crypto.jpg',
      channel: '#btc-probability',
      summary: 'Membandingkan data probabilitas pasar Bitcoin dengan struktur siklus 4 tahun, realized price, dan dinamika arus dana ETF spot menjelang 2027.'
    },
    {
      id: 'geopolitical-tensions-markets',
      category: 'Geopolitics',
      title: 'Rising Tensions in Europe: What It Means for Markets',
      comments: 193,
      views: '8.7K',
      timeAgo: '8h ago',
      image: 'assets/card-geopolitics.jpg',
      channel: '#market-outlook',
      summary: 'Evaluasi dampak eskalasi geopolitik terhadap energi, komoditas safe-haven, volatilitas valuta asing, serta pendekatan manajemen risiko portofolio jangka panjang.'
    }
  ];

  // =========================================================================
  // 2. HELPERS
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function showToast(msg) {
    const el = $('app-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  function formatMoney(usdAmount, idrOverride = null, showSign = false) {
    const isIdr = state.currency === 'IDR';
    const rawVal = isIdr
      ? (idrOverride !== null ? idrOverride : (usdAmount || 0) * state.usdIdrRate)
      : (usdAmount || 0);
    const sign = rawVal < 0 ? '-' : (showSign && rawVal > 0 ? '+' : '');
    const abs = Math.abs(rawVal);

    if (isIdr) {
      return `${sign}Rp ${Math.round(abs).toLocaleString('en-US')}`;
    }
    return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: abs < 100 ? 2 : 0, maximumFractionDigits: abs < 100 ? 2 : 0 })}`;
  }

  function formatCompactMoney(val, isIdr = state.currency === 'IDR') {
    const abs = Math.abs(val);
    if (isIdr) {
      if (abs >= 1e9) return `${(val / 1e9).toFixed(1)}B`;
      if (abs >= 1e6) return `${Math.round(val / 1e6)}M`;
      if (abs >= 1e3) return `${Math.round(val / 1e3)}K`;
      return `${Math.round(val)}`;
    }
    if (abs >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `$${(val / 1e3).toFixed(1)}K`;
    return `$${Math.round(val)}`;
  }

  function formatVolumeUsd(vol) {
    const n = Number(vol) || 0;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n)}`;
  }

  function formatDateShort(tsSec) {
    const d = new Date(tsSec * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[d.getMonth()]} ${d.getDate()}`;
  }

  function getCardArtwork(category, title) {
    const t = `${category || ''} ${title || ''}`.toLowerCase();
    if (t.includes('bitcoin') || t.includes('crypto') || t.includes('hyperliquid') || t.includes('hype')) {
      return 'assets/card-crypto.jpg';
    }
    if (t.includes('geopolit') || t.includes('tension') || t.includes('war') || t.includes('europe')) {
      return 'assets/card-geopolitics.jpg';
    }
    if (t.includes('fed') || t.includes('obligasi') || t.includes('bond') || t.includes('liquidity')) {
      return 'assets/card-fed.jpg';
    }
    return 'assets/card-macro.jpg';
  }

  // =========================================================================
  // 3. NAVIGATION & ROUTING
  // =========================================================================
  const VALID_VIEWS = ['home', 'portfolio', 'research', 'probability', 'community', 'admin'];

  function detectInitialView() {
    const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    if (path === 'research' || path === 'riset') return 'research';
    if (path === 'probability') return 'probability';
    if (path === 'community') return 'community';
    if (path === 'portfolio') return 'portfolio';
    if (path === 'admin') return 'admin';

    const hash = window.location.hash.replace('#', '').toLowerCase();
    if (VALID_VIEWS.includes(hash)) return hash;

    const params = new URLSearchParams(window.location.search);
    if (params.get('paper')) return 'research';
    if (params.get('view') && VALID_VIEWS.includes(params.get('view'))) return params.get('view');

    return 'portfolio';
  }

  function navigateTo(view, pushUrl = true) {
    if (!VALID_VIEWS.includes(view)) view = 'home';
    state.activeView = view;

    // Toggle sections
    VALID_VIEWS.forEach(v => {
      const sec = $(`view-${v}`);
      if (sec) sec.classList.toggle('active', v === view);
    });

    // Update all nav triggers (desktop, mobile bottom, drawer)
    document.querySelectorAll('[data-nav]').forEach(el => {
      if (el.classList.contains('brand-wordmark') || el.classList.contains('btn-outline-gold') || el.classList.contains('section-link') || el.classList.contains('home-pillar-card')) return;
      el.classList.toggle('active', el.dataset.nav === view);
    });

    closeDrawer();

    if (pushUrl) {
      try {
        const targetHash = `#${view}`;
        if (window.location.hash !== targetHash) {
          history.pushState({ view }, '', targetHash);
        }
      } catch (_) {}
    }

    window.scrollTo({ top: 0, behavior: 'instant' });

    // Redraw canvases once visible so dimensions are accurate
    requestAnimationFrame(() => {
      if (view === 'portfolio') drawPortfolioChart();
      if (view === 'probability') {
        drawProbabilityChart();
        drawProbabilitySparkline();
      }
      if (view === 'admin') loadAdminDashboard();
    });
  }

  // =========================================================================
  // 4. MODALS & DRAWER CONTROLS
  // =========================================================================
  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function openDrawer() {
    const d = $('menu-drawer');
    if (!d) return;
    d.classList.add('open');
    d.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    const d = $('menu-drawer');
    if (!d) return;
    d.classList.remove('open');
    d.setAttribute('aria-hidden', 'true');
  }

  // =========================================================================
  // 5. PORTFOLIO DATA, LIVE PRICES & CANVAS CHART (SS 2)
  // =========================================================================
  async function loadPortfolioData() {
    let data = null;
    try {
      const res = await fetch('/api/portfolio/summary?v=' + Date.now());
      if (res.ok) data = await res.json();
    } catch (_) {}

    if (!data) {
      try {
        const res = await fetch('data/portfolio.json?v=' + Date.now());
        if (res.ok) data = await res.json();
      } catch (_) {}
    }

    if (!data) return;

    state.portfolio = data;
    if (data.usdIdrRate && data.usdIdrRate > 10000) {
      state.usdIdrRate = data.usdIdrRate;
    }
    if (data.marketPrices) {
      if (data.marketPrices.BTC?.usd) state.livePrices.BTC = data.marketPrices.BTC.usd;
      if (data.marketPrices.HYPE?.usd) state.livePrices.HYPE = data.marketPrices.HYPE.usd;
    }

    renderPortfolioUI();
    fetchLiveMarketTickers();
  }

  async function fetchLiveMarketTickers() {
    // 1. Live FX USD/IDR
    try {
      const fxRes = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(4000) });
      if (fxRes.ok) {
        const fx = await fxRes.json();
        if (fx?.rates?.IDR > 10000) state.usdIdrRate = Math.round(fx.rates.IDR);
      }
    } catch (_) {}

    // 2. Live Hyperliquid L1 official mid prices (BTC & HYPE)
    try {
      const hlRes = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'allMids' }),
        signal: AbortSignal.timeout(4000)
      });
      if (hlRes.ok) {
        const mids = await hlRes.json();
        if (mids.BTC) state.livePrices.BTC = parseFloat(mids.BTC);
        if (mids.HYPE) state.livePrices.HYPE = parseFloat(mids.HYPE);
      }
    } catch (_) {}

    // Recompute live portfolio valuations with updated spot prices
    if (state.portfolio && Array.isArray(state.portfolio.holdings)) {
      let totalUsd = 0;
      state.portfolio.holdings.forEach(h => {
        const liveUsd = state.livePrices[h.code] || h.currentPriceUsd;
        if (liveUsd > 0) {
          h.currentPriceUsd = liveUsd;
          h.currentPriceIdr = Math.round(liveUsd * state.usdIdrRate);
          h.valueUsd = h.quantity * liveUsd;
          h.valueIdr = Math.round(h.valueUsd * state.usdIdrRate);
          h.unrealizedPnlIdr = h.valueIdr - (h.totalCostIdr || 0);
          h.unrealizedPnlUsd = h.unrealizedPnlIdr / state.usdIdrRate;
          h.unrealizedPnlPct = h.totalCostIdr > 0 ? (h.unrealizedPnlIdr / h.totalCostIdr) * 100 : 0;
        }
        totalUsd += h.valueUsd || 0;
      });

      if (totalUsd > 0) {
        state.portfolio.totalValuationUsd = totalUsd;
        state.portfolio.totalValuationIdr = Math.round(totalUsd * state.usdIdrRate);
        state.portfolio.holdings.forEach(h => {
          h.allocationPct = parseFloat(((h.valueUsd / totalUsd) * 100).toFixed(2));
        });
      }
    }

    if (state.livePrices.BTC > 0 && $('home-live-btc')) {
      $('home-live-btc').textContent = `BTC $${Math.round(state.livePrices.BTC).toLocaleString('en-US')} · Live`;
    }

    renderPortfolioUI();
  }

  function renderPortfolioUI() {
    const pf = state.portfolio;
    if (!pf) return;

    const totalUsd = pf.totalValuationUsd || 0;
    const totalIdr = pf.totalValuationIdr || Math.round(totalUsd * state.usdIdrRate);
    const contribIdr = pf.totalInvestedIdr || 0;
    const contribUsd = contribIdr / state.usdIdrRate;
    const realizedIdr = pf.realizedPnlIdr || 0;
    const realizedUsd = pf.realizedPnlUsd || (realizedIdr / state.usdIdrRate);

    const unrealizedIdr = totalIdr - contribIdr;
    const unrealizedUsd = totalUsd - contribUsd;
    const unrealizedPct = contribIdr > 0 ? (unrealizedIdr / contribIdr) * 100 : 0;
    const realizedPct = contribIdr > 0 ? (realizedIdr / contribIdr) * 100 : 0;

    // Top 3 KPI Cards
    $('pf-val-display').textContent = formatMoney(totalUsd, totalIdr);
    $('pf-contrib-display').textContent = formatMoney(contribUsd, contribIdr);

    const deltaEl = $('pf-val-delta');
    const isUp = unrealizedPct >= 0;
    deltaEl.className = `kpi-mini-delta tabular ${isUp ? 'delta-up' : 'delta-down'}`;
    deltaEl.textContent = `${isUp ? '▲' : '▼'} ${isUp ? '+' : ''}${unrealizedPct.toFixed(2)}%`;

    $('pf-realized-pct').textContent = `${realizedPct >= 0 ? '+' : ''}${realizedPct.toFixed(2)}%`;
    $('pf-realized-sub').textContent = formatMoney(realizedUsd, realizedIdr, true);

    // Home KPI sync
    if ($('home-kpi-portfolio')) {
      $('home-kpi-portfolio').textContent = formatMoney(totalUsd, totalIdr);
      $('home-kpi-portfolio-sub').textContent = `BTC & HYPE · ${isUp ? '+' : ''}${unrealizedPct.toFixed(1)}% vs cost`;
    }

    // Portfolio Summary Card
    const unEl = $('pf-summary-unrealized');
    unEl.textContent = formatMoney(unrealizedUsd, unrealizedIdr, true);
    unEl.className = `summary-col-val tabular ${unrealizedIdr >= 0 ? 'delta-up' : 'delta-down'}`;

    const unPctEl = $('pf-summary-unrealized-pct');
    unPctEl.textContent = `(${unrealizedPct >= 0 ? '+' : ''}${unrealizedPct.toFixed(2)}%)`;
    unPctEl.className = `summary-col-sub tabular ${unrealizedIdr >= 0 ? 'delta-up' : 'delta-down'}`;

    $('pf-summary-realized').textContent = formatMoney(realizedUsd, realizedIdr, true);
    $('pf-summary-realized-pct').textContent = `(${realizedPct >= 0 ? '+' : ''}${realizedPct.toFixed(2)}%)`;
    $('pf-summary-contrib').textContent = formatMoney(contribUsd, contribIdr);
    $('pf-summary-rate').textContent = `1 USD = Rp ${state.usdIdrRate.toLocaleString('en-US')}`;

    // Asset Allocation Donut + List
    renderAllocationDonut(pf.holdings || []);

    // Detailed Holdings & Ledger
    renderHoldingsDetail(pf.holdings || []);
    renderLedgerTable(pf.transactions || []);

    // Performance Chart
    drawPortfolioChart();
  }

  function renderAllocationDonut(holdings) {
    const svg = $('pf-donut-svg');
    const listEl = $('pf-allocation-list');
    if (!svg || !listEl) return;

    const palette = ['#c9a96e', '#6f6c66', '#9b865c', '#4b4945'];
    const radius = 46;
    const circumference = 2 * Math.PI * radius;

    let offset = 0;
    let circles = `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="13"></circle>`;

    const sorted = [...holdings].sort((a, b) => (b.allocationPct || 0) - (a.allocationPct || 0));
    if (sorted[0]) {
      $('pf-donut-pct').textContent = `${Math.round(sorted[0].allocationPct || 0)}%`;
      $('pf-donut-sym').textContent = sorted[0].code;
    }

    let rowsHtml = '';
    let totalPct = 0;

    sorted.forEach((h, idx) => {
      const pct = Number(h.allocationPct) || 0;
      totalPct += pct;
      const color = palette[idx % palette.length];
      const segLen = (pct / 100) * circumference;

      circles += `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="${color}" stroke-width="13" stroke-dasharray="${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" stroke-linecap="butt"></circle>`;
      offset += segLen;

      rowsHtml += `
        <div class="allocation-row">
          <span class="allocation-name-wrap">
            <span class="allocation-dot" style="background:${color};"></span>
            <span class="allocation-name">${escapeHtml(h.name)} (${escapeHtml(h.code)})</span>
          </span>
          <span class="allocation-pct tabular">${pct.toFixed(2)}%</span>
        </div>`;
    });

    rowsHtml += `
      <div class="allocation-total-row">
        <span>Total</span>
        <span class="tabular">${Math.min(100, totalPct).toFixed(2)}%</span>
      </div>`;

    svg.innerHTML = circles;
    listEl.innerHTML = rowsHtml;
  }

  function renderHoldingsDetail(holdings) {
    const grid = $('pf-holdings-grid');
    if (!grid) return;

    if (!holdings.length) {
      grid.innerHTML = '<p style="color:var(--text-muted); font-size:0.85rem;">No active holdings recorded.</p>';
      return;
    }

    grid.innerHTML = holdings.map(h => {
      const up = (h.unrealizedPnlIdr || 0) >= 0;
      return `
        <div class="holding-detail-card">
          <div class="holding-detail-head">
            <div class="holding-badge-left">
              <div class="holding-avatar">${h.code === 'BTC' ? '₿' : escapeHtml(h.code.slice(0, 1))}</div>
              <div>
                <div style="font-weight:600; font-size:0.92rem;">${escapeHtml(h.name)} <span style="color:var(--text-muted); font-weight:400;">${escapeHtml(h.code)}</span></div>
                <div class="font-mono" style="font-size:0.74rem; color:var(--text-secondary);">${escapeHtml(h.unitsText || (h.quantity + ' ' + h.code))}</div>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="tabular" style="font-weight:600; font-size:0.95rem;">${formatMoney(h.valueUsd, h.valueIdr)}</div>
              <div class="tabular ${up ? 'delta-up' : 'delta-down'}" style="font-size:0.74rem;">${up ? '+' : ''}${(h.unrealizedPnlPct || 0).toFixed(2)}%</div>
            </div>
          </div>
          <div class="holding-metrics-row tabular">
            <div>
              <div class="holding-metric-lbl">Avg Entry Price</div>
              <div>${formatMoney(h.avgBuyPriceUsd, h.avgBuyPriceIdr)}</div>
            </div>
            <div>
              <div class="holding-metric-lbl">Live Spot Price</div>
              <div>${formatMoney(h.currentPriceUsd, h.currentPriceIdr)}</div>
            </div>
            <div>
              <div class="holding-metric-lbl">Cost Basis</div>
              <div>${formatMoney(h.totalCostUsd, h.totalCostIdr)}</div>
            </div>
            <div>
              <div class="holding-metric-lbl">Unrealized P&amp;L</div>
              <div class="${up ? 'delta-up' : 'delta-down'}">${formatMoney(h.unrealizedPnlUsd, h.unrealizedPnlIdr, true)}</div>
            </div>
          </div>
        </div>`;
    }).join('');
  }

  function renderLedgerTable(transactions) {
    const tbody = $('pf-ledger-tbody');
    if (!tbody) return;

    const filtered = state.pfTxFilter === 'ALL'
      ? transactions
      : transactions.filter(t => (t.type || '').toUpperCase() === state.pfTxFilter);

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No transactions in this category.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.slice(0, 25).map(tx => {
      const dateStr = tx.timestamp ? new Date(tx.timestamp).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
      const type = (tx.type || 'BUY').toUpperCase();
      const amountIdr = Number(tx.amountIdr) || 0;
      const rateIdr = Number(tx.rateIdr) || 0;
      return `
        <tr>
          <td class="tabular">${escapeHtml(dateStr)}</td>
          <td><span class="tx-type-badge ${type}">${type}</span></td>
          <td style="color:var(--text-primary); font-weight:500;">${escapeHtml(tx.asset || '—')}</td>
          <td class="font-mono tabular">${Number(tx.quantity || 0).toLocaleString('en-US', { maximumFractionDigits: 6 })}</td>
          <td class="tabular">${formatMoney(rateIdr / state.usdIdrRate, rateIdr)}</td>
          <td class="tabular" style="color:var(--text-primary);">${formatMoney(amountIdr / state.usdIdrRate, amountIdr)}</td>
          <td class="font-mono" style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(tx.referenceId || '—')}</td>
        </tr>`;
    }).join('');
  }

  function getPortfolioSeries(range) {
    const pf = state.portfolio;
    const histObj = pf && (pf.historical || pf.history);
    if (!histObj) return { labels: [], values: [] };

    // Map 1M -> 30D, 3M -> 90D, 6M -> 1Y slice, 1Y -> 1Y
    let bucket = histObj['1Y'] || histObj['90D'] || histObj['30D'] || histObj['7D'];
    if (range === '1M' && histObj['30D']) bucket = histObj['30D'];
    else if (range === '3M' && histObj['90D']) bucket = histObj['90D'];

    const rawPts = Array.isArray(bucket?.dataPoints) ? [...bucket.dataPoints] : [];
    const rawLabels = Array.isArray(bucket?.labels) ? [...bucket.labels] : [];

    // Strip leading zeros for cleaner growth curve while preserving latest live valuation
    let firstNonZero = rawPts.findIndex(v => v > 0);
    if (firstNonZero < 0) firstNonZero = 0;

    let pts = rawPts.slice(Math.max(0, firstNonZero - 1));
    let labels = rawLabels.slice(Math.max(0, firstNonZero - 1));

    if (range === '6M' && pts.length > 14) {
      pts = pts.slice(-14);
      labels = labels.slice(-14);
    }

    // Update last point with live calculated total
    if (pts.length > 0 && pf.totalValuationUsd > 0) {
      pts[pts.length - 1] = pf.totalValuationUsd;
    }

    const mult = state.currency === 'IDR' ? state.usdIdrRate : 1;
    const values = pts.map(v => v * mult);
    return { labels, values };
  }

  function drawLineAreaChart(canvas, options) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const pad = { top: 26, right: 16, bottom: 28, left: 48 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);

    const { values, labels, minVal, maxVal, yFormatter, lineColor, areaTopColor, glowColor, hoverIndex } = options;
    if (!values || values.length < 2) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = '12px Inter, sans-serif';
      ctx.fillText('Loading market series...', pad.left, H / 2);
      return;
    }

    const lo = minVal !== undefined ? minVal : Math.min(...values) * 0.9;
    const hi = maxVal !== undefined ? maxVal : Math.max(...values) * 1.12 || 1;
    const span = Math.max(hi - lo, 0.001);

    const getX = (i) => pad.left + (i / (values.length - 1)) * plotW;
    const getY = (v) => pad.top + plotH - ((v - lo) / span) * plotH;

    // Horizontal grid lines + Y-axis labels
    const ticks = options.yTicks || [lo, lo + span * 0.33, lo + span * 0.66, hi];
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    ticks.forEach(tv => {
      const y = getY(tv);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillText(yFormatter(tv), pad.left - 8, y);
    });

    // Subtle vertical grid lines & X labels (4 evenly spaced)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xCount = 4;
    for (let k = 0; k < xCount; k++) {
      const idx = Math.round((k / (xCount - 1)) * (values.length - 1));
      const x = getX(idx);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      const lbl = labels[idx] || '';
      const alignX = k === 0 ? Math.max(x, pad.left + 16) : (k === xCount - 1 ? Math.min(x, W - pad.right - 16) : x);
      ctx.fillText(lbl, alignX, pad.top + plotH + 10);
    }

    // Area gradient fill
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    grad.addColorStop(0, areaTopColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.beginPath();
    values.forEach((v, i) => {
      const x = getX(i);
      const y = getY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(getX(values.length - 1), pad.top + plotH);
    ctx.lineTo(getX(0), pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Main line stroke
    ctx.beginPath();
    values.forEach((v, i) => {
      const x = getX(i);
      const y = getY(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Glowing endpoint dot
    const lastIdx = values.length - 1;
    const lx = getX(lastIdx);
    const ly = getY(values[lastIdx]);
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 12);
    glow.addColorStop(0, glowColor);
    glow.addColorStop(1, 'rgba(201, 169, 110, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, ly, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff5dc';
    ctx.beginPath();
    ctx.arc(lx, ly, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // Interactive Hover Crosshair
    if (hoverIndex !== undefined && hoverIndex !== null && hoverIndex >= 0 && hoverIndex < values.length) {
      const hx = getX(hoverIndex);
      const hy = getY(values[hoverIndex]);
      ctx.strokeStyle = 'rgba(201, 169, 110, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#c9a96e';
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPortfolioChart(hoverIndex = null) {
    const canvas = $('portfolio-chart');
    const { labels, values } = getPortfolioSeries(state.pfRange);
    state.pfChartSeries = { labels, values };

    const pf = state.portfolio;
    if (pf && $('pf-chart-pill')) {
      $('pf-chart-pill').textContent = formatMoney(pf.totalValuationUsd, pf.totalValuationIdr);
    }

    const maxV = Math.max(...values, 1);
    const minV = Math.max(0, Math.min(...values) * 0.75);

    drawLineAreaChart(canvas, {
      values,
      labels,
      minVal: minV,
      maxVal: maxV * 1.15,
      yFormatter: (v) => formatCompactMoney(v),
      lineColor: '#d4b886',
      areaTopColor: 'rgba(201, 169, 110, 0.24)',
      glowColor: 'rgba(226, 201, 151, 0.85)',
      hoverIndex
    });
  }

  function bindCanvasHover(canvasId, tooltipId, getSeriesFn, drawFn, formatTooltipFn) {
    const canvas = $(canvasId);
    const tip = $(tooltipId);
    if (!canvas || !tip) return;

    const handleMove = (clientX) => {
      const { labels, values } = getSeriesFn();
      if (!values || values.length < 2) return;
      const rect = canvas.getBoundingClientRect();
      const padLeft = 48;
      const padRight = 16;
      const relX = Math.max(0, Math.min(rect.width - padLeft - padRight, clientX - rect.left - padLeft));
      const ratio = relX / Math.max(1, rect.width - padLeft - padRight);
      const idx = Math.round(ratio * (values.length - 1));
      drawFn(idx);
      tip.textContent = formatTooltipFn(labels[idx], values[idx]);
      tip.classList.add('visible');
    };

    const handleLeave = () => {
      drawFn(null);
      tip.classList.remove('visible');
    };

    canvas.addEventListener('mousemove', e => handleMove(e.clientX));
    canvas.addEventListener('mouseleave', handleLeave);
    canvas.addEventListener('touchstart', e => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
    canvas.addEventListener('touchmove', e => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
    canvas.addEventListener('touchend', handleLeave);
  }

  // =========================================================================
  // 6. RESEARCH VIEW + UPLOAD STUDIO + PAPER READER (SS 1)
  // =========================================================================
  async function loadResearchPapers() {
    let basePapers = [];
    let isLocked = true;
    try {
      const res = await fetch('/api/research?v=' + Date.now(), { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          basePapers = data;
          isLocked = !state.entitlements.hasResearch;
        } else if (data && Array.isArray(data.papers)) {
          basePapers = data.papers;
          isLocked = Boolean(data.locked);
        }
      }
    } catch (_) {}

    state.researchLocked = isLocked;

    // Only merge custom localStorage papers if admin
    let custom = [];
    if (state.entitlements.isAdmin) {
      try {
        const raw = localStorage.getItem('almere_custom_research_papers');
        if (raw) custom = JSON.parse(raw);
      } catch (_) {}
    }

    const mergedMap = new Map();
    [...custom, ...basePapers].forEach(p => {
      if (p && p.id && !mergedMap.has(p.id)) {
        mergedMap.set(p.id, p);
      }
    });

    state.papers = Array.from(mergedMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if ($('home-kpi-research')) {
      $('home-kpi-research').textContent = `${state.papers.length} Papers`;
    }

    renderResearchCards();
    renderHomeResearchPreview();

    // If reader modal is currently open, refresh its content seamlessly after unlock
    if (state.openPaperId && $('paper-reader-modal')?.classList.contains('open')) {
      openPaperReader(state.openPaperId);
    }

    // Support deep link ?paper=slug
    const params = new URLSearchParams(window.location.search);
    const deepSlug = params.get('paper');
    if (deepSlug && !state.openPaperId) {
      const found = state.papers.find(p => p.id === deepSlug || p.slug === deepSlug);
      if (found) openPaperReader(found.id);
    }
  }

  function buildResearchCardHtml(paper) {
    const bg = paper.coverImage || getCardArtwork(paper.category, paper.title);
    const cat = (paper.category || 'Macro').toUpperCase();
    const lockTag = paper.locked
      ? `<span class="lock-pill-mini" title="Abstract tersedia — Berlangganan untuk isi lengkap">PRO</span>`
      : '';
    return `
      <button type="button" class="editorial-card" data-open-paper="${escapeHtml(paper.id)}">
        <div class="editorial-card-bg" style="background-image:url('${escapeHtml(bg)}');"></div>
        <div class="editorial-card-scrim"></div>
        <div class="editorial-card-content">
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="category-badge">${escapeHtml(cat)}</span>
            ${lockTag}
          </div>
          <h3 class="editorial-card-title">${escapeHtml(paper.title)}</h3>
          <div class="editorial-card-footer">
            <div class="editorial-meta">
              <span class="editorial-meta-item">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M5 1.5v3M11 1.5v3M2 6.5h12"/></svg>
                ${escapeHtml(paper.date || '2026')}
              </span>
              <span>&middot;</span>
              <span class="editorial-meta-item">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.4"/></svg>
                ${escapeHtml(paper.readTime || '8 min read')}
              </span>
            </div>
            <span class="arrow-circle" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8h10M9 4l4 4-4 4"/></svg>
            </span>
          </div>
        </div>
      </button>`;
  }

  function renderResearchCards() {
    const grid = $('research-cards-grid');
    if (!grid) return;

    const filtered = state.researchCat === 'All'
      ? state.papers
      : state.papers.filter(p => {
          const cat = (p.category || '').toLowerCase();
          const title = (p.title || '').toLowerCase();
          const want = state.researchCat.toLowerCase();
          if (want === 'crypto') return cat === 'crypto' || title.includes('bitcoin') || title.includes('hyperliquid');
          return cat === want;
        });

    const visible = state.researchShowAll ? filtered : filtered.slice(0, 4);

    if (!visible.length) {
      grid.innerHTML = `<div class="lux-card" style="grid-column:1/-1; text-align:center; padding:34px; color:var(--text-secondary);">Belum ada riset pada kategori <strong>${escapeHtml(state.researchCat)}</strong>. Klik <strong>+ Upload Research</strong> untuk menerbitkan riset baru.</div>`;
    } else {
      grid.innerHTML = visible.map(buildResearchCardHtml).join('');
    }

    if ($('research-view-all-label')) {
      $('research-view-all-label').textContent = state.researchShowAll ? 'Show Less' : `View All (${filtered.length})`;
    }
  }

  function renderHomeResearchPreview() {
    const wrap = $('home-research-preview');
    if (!wrap) return;
    wrap.innerHTML = state.papers.slice(0, 2).map(buildResearchCardHtml).join('');
  }

  function openPaperReader(paperId) {
    const paper = state.papers.find(p => p.id === paperId || p.slug === paperId);
    if (!paper) return;

    state.openPaperId = paper.id;
    $('reader-category').textContent = (paper.category || 'MACRO').toUpperCase();
    $('reader-date').textContent = paper.date || '';
    $('reader-readtime').textContent = paper.readTime || '8 min read';
    $('reader-title').textContent = paper.title || '';
    $('reader-subtitle').textContent = paper.subtitle || '';
    $('reader-abstract').textContent = paper.abstract || 'No executive summary provided.';

    const isLocked = Boolean(paper.locked) && !state.entitlements.hasResearch;
    const paywallEl = $('reader-paywall-block');
    const unlockedEl = $('reader-unlocked-content');
    const pdfBtn = $('reader-pdf-btn');
    const printBtn = $('reader-print-btn');

    if (isLocked) {
      if (paywallEl) paywallEl.style.display = 'block';
      if (unlockedEl) unlockedEl.style.display = 'none';
      if (pdfBtn) pdfBtn.style.display = 'none';
      if (printBtn) printBtn.style.display = 'none';
      const signinBtn = $('reader-paywall-signin-btn');
      if (signinBtn) signinBtn.style.display = state.user ? 'none' : 'inline-flex';
      const descEl = $('reader-paywall-desc');
      if (descEl) {
        const metaParts = [];
        if (paper.sectionCount) metaParts.push(`${paper.sectionCount} bagian analisis lengkap`);
        if (paper.hasPdf) metaParts.push('dokumen PDF resmi');
        const extra = metaParts.length ? ` (${metaParts.join(' & ')})` : '';
        descEl.innerHTML = `Abstrak tersedia publik. Buka isi lengkap${extra} dengan <strong>Research Pass (Rp 15.000/minggu)</strong> atau <strong>All-Access Bundle (Rp 25.000/bulan)</strong>.`;
      }
      openModal('paper-reader-modal');
      return;
    }

    if (paywallEl) paywallEl.style.display = 'none';
    if (unlockedEl) unlockedEl.style.display = 'block';
    if (printBtn) printBtn.style.display = 'inline-flex';

    if (paper.pdfUrl) {
      pdfBtn.href = paper.pdfUrl;
      pdfBtn.style.display = 'inline-flex';
    } else {
      pdfBtn.style.display = 'none';
    }

    const tkBox = $('reader-takeaways-box');
    const tkList = $('reader-takeaways');
    if (Array.isArray(paper.keyTakeaways) && paper.keyTakeaways.length) {
      tkBox.style.display = 'block';
      tkList.innerHTML = paper.keyTakeaways.map(item => `<li>${escapeHtml(item)}</li>`).join('');
    } else {
      tkBox.style.display = 'none';
    }

    const bodyEl = $('reader-body');
    if (Array.isArray(paper.sections) && paper.sections.length) {
      bodyEl.innerHTML = paper.sections.map(sec => {
        const contentHtml = typeof sec.content === 'string'
          ? (sec.content.trim().startsWith('<') ? sec.content : `<p>${escapeHtml(sec.content).replace(/\n\n/g, '</p><p>')}</p>`)
          : '';
        return `
          <div class="paper-section-block">
            <h2>${escapeHtml(sec.heading || '')}</h2>
            ${contentHtml}
          </div>`;
      }).join('');
    } else if (paper.rawContent) {
      bodyEl.innerHTML = `<div class="paper-section-block"><p>${escapeHtml(paper.rawContent).replace(/\n\n/g, '</p><p>')}</p></div>`;
    } else {
      bodyEl.innerHTML = '';
    }

    $('reader-methodology').textContent = paper.methodology || 'Independent market data and internal Almere & Co. research analysis.';
    $('reader-disclaimer').textContent = paper.disclaimer || 'For informational and educational purposes only. Not financial advice.';

    openModal('paper-reader-modal');
  }

  async function handleUploadResearchSubmit(e) {
    e.preventDefault();
    const title = $('up-title').value.trim();
    const abstract = $('up-abstract').value.trim();
    if (!title || !abstract) return;

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `paper-${Date.now()}`;
    const now = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const dateDisplay = `${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;

    const takeaways = $('up-takeaways').value
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean);

    const bodyParagraphs = $('up-content').value
      .split(/\n{2,}/)
      .map(s => s.trim())
      .filter(Boolean);

    const newPaper = {
      id: slug,
      slug,
      title,
      subtitle: $('up-subtitle').value.trim(),
      category: $('up-category').value || 'Macro',
      date: dateDisplay,
      publication_date: now.toISOString().slice(0, 10),
      timestamp: Date.now(),
      readTime: $('up-readtime').value.trim() || '8 min read',
      author: $('up-author').value.trim() || 'Almere Research Team',
      abstract,
      keyTakeaways: takeaways,
      sections: bodyParagraphs.length
        ? [{ heading: 'Analisis Lengkap', content: bodyParagraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('') }]
        : [],
      pdfUrl: $('up-pdf').value.trim(),
      methodology: 'Almere & Co. Institutional Research & Public Market Data.',
      disclaimer: 'Dokumen ini disusun untuk tujuan informasi dan edukasi, bukan merupakan nasihat investasi.'
    };

    // Persist locally immediately
    try {
      const existing = JSON.parse(localStorage.getItem('almere_custom_research_papers') || '[]');
      const next = [newPaper, ...existing.filter(x => x.id !== newPaper.id)];
      localStorage.setItem('almere_custom_research_papers', JSON.stringify(next));
    } catch (_) {}

    // Also persist to local backend if available
    try {
      await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPaper)
      });
    } catch (_) {}

    state.papers = [newPaper, ...state.papers.filter(x => x.id !== newPaper.id)];
    state.researchCat = 'All';
    document.querySelectorAll('[data-research-cat]').forEach(b => b.classList.toggle('active', b.dataset.researchCat === 'All'));
    renderResearchCards();
    renderHomeResearchPreview();

    if ($('home-kpi-research')) {
      $('home-kpi-research').textContent = `${state.papers.length} Papers`;
    }

    $('upload-research-form').reset();
    closeModal('upload-research-modal');
    showToast('Research paper published successfully!');
  }

  function exportResearchJson() {
    const blob = new Blob([JSON.stringify(state.papers, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'research_papers.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported research_papers.json');
  }

  // =========================================================================
  // 7. POLYMARKET BITCOIN PROBABILITY ENGINE (SS 3)
  // =========================================================================
  async function loadPolymarketBitcoin(forceRefresh = false, silent = false) {
    const statusEl = $('prob-api-status');
    if (statusEl && !silent) statusEl.textContent = forceRefresh ? 'Syncing Live BTC Odds...' : 'Live Feed · Bitcoin Only';

    let payload = null;
    try {
      const res = await fetch(`/api/polymarket/bitcoin${forceRefresh ? '?refresh=1' : ''}`, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) payload = await res.json();
    } catch (_) {}

    if (!payload || !Array.isArray(payload.markets) || !payload.markets.length) {
      if (statusEl) statusEl.textContent = 'Live Feed Unavailable';
      return;
    }

    state.probLocked = Boolean(payload.locked);
    state.btcMarkets = payload.markets;
    state.btcEvents = payload.events || [];

    if (statusEl) {
      statusEl.textContent = `Live Feed · ${payload.totalMarkets || payload.markets.length} BTC Markets`;
    }

    if ($('prob-market-count')) {
      $('prob-market-count').textContent = state.probLocked
        ? `Unlock ${payload.totalMarkets || 260}+ live BTC targets`
        : `${state.btcMarkets.length} live BTC targets`;
    }

    applyProbabilityPaywallUI();

    // Select flagship or keep current selection
    const currentId = state.selectedMarket?.id;
    const nextSelected =
      state.btcMarkets.find(m => m.id === currentId) ||
      state.btcMarkets.find(m => m.id === payload.flagshipId) ||
      state.btcMarkets[0];

    renderBtcMatrix();
    renderHomeBtcOdds();

    if (nextSelected) {
      await selectBitcoinMarket(nextSelected);
    }
  }

  function applyProbabilityPaywallUI() {
    const contentEl = $('prob-paywall-content');
    const overlayEl = $('prob-paywall-overlay');
    const signinBtn = $('prob-paywall-signin-btn');
    if (!contentEl || !overlayEl) return;

    if (state.probLocked) {
      contentEl.classList.add('paywall-blurred');
      overlayEl.style.display = 'flex';
      if (signinBtn) signinBtn.style.display = state.user ? 'none' : 'inline-flex';
      // Populate soft preview curve behind the blur so visual depth looks polished
      const nowSec = Math.floor(Date.now() / 1000);
      const mockPts = [38, 41, 39, 44, 47, 45, 51, 54, 49, 53, 58, 56, 61, 64, 62, 68].map((p, i) => ({
        t: nowSec - (16 - i) * 5 * 86400,
        p
      }));
      state.probHistory = {
        points: mockPts,
        keyLevels: { ago7d: 58.0, ago30d: 44.0, current: state.selectedMarket?.probability || 68.0 }
      };
      $('prob-level-7d').textContent = '••.•%';
      $('prob-level-30d').textContent = '••.•%';
      drawProbabilityChart();
      drawProbabilitySparkline();
    } else {
      contentEl.classList.remove('paywall-blurred');
      overlayEl.style.display = 'none';
    }
  }

  async function selectBitcoinMarket(market) {
    state.selectedMarket = market;

    // Update top metric cards immediately (masked when locked)
    $('prob-current-pct').textContent = state.probLocked ? '••.•%' : `${market.probability.toFixed(1)}%`;
    $('prob-target-label').textContent = state.probLocked ? 'BTC ≥ $•••,•••' : market.shortLabel;
    $('prob-chart-pill').textContent = state.probLocked ? '••.•%' : `${market.probability.toFixed(1)}%`;
    $('prob-level-now').textContent = state.probLocked ? '••.•%' : `${market.probability.toFixed(1)}%`;

    // Home KPI sync
    if ($('home-kpi-prob')) {
      $('home-kpi-prob').textContent = state.probLocked ? 'PRO Only' : `${market.probability.toFixed(1)}%`;
      $('home-kpi-prob-sub').textContent = state.probLocked ? 'Unlock 260+ live Bitcoin odds' : market.shortLabel;
    }

    // Initial weekly delta from Gamma metadata
    updateWeeklyDeltaUI(market.oneWeekChange);

    // Highlight active row in matrix
    renderBtcMatrix();

    // Update Market Insight summary
    updateMarketInsight(market, null);

    // Load historical curve
    await loadProbabilityHistory(market.tokenId, state.probRange);
  }

  function updateWeeklyDeltaUI(change7d) {
    const el = $('prob-weekly-delta');
    if (!el) return;
    if (change7d === null || change7d === undefined || isNaN(change7d)) {
      el.className = 'prob-delta-line tabular delta-neutral';
      el.textContent = 'Live market orderbook';
      return;
    }
    const up = change7d >= 0;
    el.className = `prob-delta-line tabular ${up ? 'delta-up' : 'delta-down'}`;
    el.textContent = `${up ? '▲' : '▼'} ${up ? '+' : ''}${change7d.toFixed(1)}% vs. last week`;
  }

  function updateMarketInsight(market, keyLevels) {
    const el = $('prob-insight-text');
    if (!el || !market) return;

    const prob = market.probability.toFixed(1);
    const vol = formatVolumeUsd(market.volume);
    let sentiment = 'remains closely contested';
    if (market.probability >= 70) sentiment = 'shows strong market conviction';
    else if (market.probability >= 40) sentiment = 'reflects active two-way market pricing';
    else if (market.probability >= 15) sentiment = 'implies meaningful tail-risk pricing';
    else sentiment = 'prices this outcome as a low-probability scenario';

    let trendNote = '';
    const chg = keyLevels?.change7d ?? market.oneWeekChange;
    if (typeof chg === 'number' && !isNaN(chg) && Math.abs(chg) >= 0.5) {
      trendNote = chg > 0
        ? ` Probability rose +${chg.toFixed(1)}% over the past 7 days.`
        : ` Probability eased ${chg.toFixed(1)}% over the past 7 days.`;
    }

    el.textContent = `Market sentiment for "${market.shortLabel}" ${sentiment}, with a ${prob}% implied probability across ${vol} in active market volume.${trendNote}`;
  }

  async function loadProbabilityHistory(tokenId, range = '3M') {
    if (state.probLocked || !tokenId) return;

    let hist = null;
    try {
      const res = await fetch(`/api/polymarket/history?token_id=${encodeURIComponent(tokenId)}&range=${encodeURIComponent(range)}`, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(7000)
      });
      if (res.status === 402) {
        state.probLocked = true;
        applyProbabilityPaywallUI();
        return;
      }
      if (res.ok) hist = await res.json();
    } catch (_) {}

    if (!hist || !Array.isArray(hist.points) || !hist.points.length) return;
    state.probHistory = hist;

    const kl = hist.keyLevels || {};
    $('prob-level-7d').textContent = kl.ago7d !== null && kl.ago7d !== undefined ? `${kl.ago7d.toFixed(1)}%` : '—%';
    $('prob-level-30d').textContent = kl.ago30d !== null && kl.ago30d !== undefined ? `${kl.ago30d.toFixed(1)}%` : '—%';
    $('prob-level-now').textContent = `${(state.selectedMarket?.probability ?? kl.current ?? 0).toFixed(1)}%`;

    if (kl.change7d !== null && kl.change7d !== undefined) {
      updateWeeklyDeltaUI(kl.change7d);
    }

    updateMarketInsight(state.selectedMarket, kl);
    drawProbabilityChart();
    drawProbabilitySparkline();
  }

  function getProbabilitySeries() {
    const pts = state.probHistory?.points || [];
    return {
      labels: pts.map(pt => formatDateShort(pt.t)),
      values: pts.map(pt => pt.p)
    };
  }

  function drawProbabilityChart(hoverIndex = null) {
    const canvas = $('probability-chart');
    const { labels, values } = getProbabilitySeries();
    if (state.selectedMarket && $('prob-chart-pill')) {
      $('prob-chart-pill').textContent = `${state.selectedMarket.probability.toFixed(1)}%`;
    }

    drawLineAreaChart(canvas, {
      values,
      labels,
      minVal: 0,
      maxVal: 100,
      yTicks: [25, 50, 75, 100],
      yFormatter: (v) => `${Math.round(v)}%`,
      lineColor: '#ede8dd',
      areaTopColor: 'rgba(201, 169, 110, 0.22)',
      glowColor: 'rgba(235, 206, 146, 0.9)',
      hoverIndex
    });
  }

  function drawProbabilitySparkline() {
    const canvas = $('prob-sparkline');
    if (!canvas) return;
    const pts = state.probHistory?.points || [];
    if (pts.length < 2) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const vals = pts.slice(-36).map(p => p.p);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(max - min, 1);

    const grad = ctx.createLinearGradient(0, 6, 0, H);
    grad.addColorStop(0, 'rgba(201, 169, 110, 0.22)');
    grad.addColorStop(1, 'rgba(201, 169, 110, 0)');

    ctx.beginPath();
    vals.forEach((v, i) => {
      const x = (i / (vals.length - 1)) * W;
      const y = H - 8 - ((v - min) / span) * (H - 18);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = 'rgba(226, 201, 151, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  function buildMarketRowHtml(m, isActive) {
    const dirLabel = m.direction === 'up' ? 'UP ↑' : (m.direction === 'down' ? 'DOWN ↓' : 'EVENT');
    return `
      <button type="button" class="btc-market-row ${isActive ? 'active' : ''}" data-select-btc="${escapeHtml(m.id)}">
        <div>
          <div class="btc-row-title">
            <span class="dir-tag ${m.direction}">${dirLabel}</span>
            <span>${escapeHtml(m.shortLabel)}</span>
          </div>
        </div>
        <div class="btc-row-prob tabular">${m.probability.toFixed(1)}%</div>
        <div class="btc-prob-bar-track">
          <div class="btc-prob-bar-fill" style="width:${Math.max(2, Math.min(100, m.probability))}%;"></div>
        </div>
      </button>`;
  }

  function renderBtcMatrix() {
    const list = $('btc-matrix-list');
    if (!list) return;

    const filtered = state.probDirFilter === 'all'
      ? state.btcMarkets
      : state.btcMarkets.filter(m => m.direction === state.probDirFilter);

    const activeId = state.selectedMarket?.id;
    const rows = filtered.slice(0, 8);

    if (!rows.length) {
      list.innerHTML = '<div style="padding:18px; text-align:center; font-size:0.84rem; color:var(--text-muted);">No active Bitcoin markets in this filter.</div>';
      return;
    }

    list.innerHTML = rows.map(m => buildMarketRowHtml(m, m.id === activeId)).join('');
  }

  function renderHomeBtcOdds() {
    const wrap = $('home-btc-odds-list');
    if (!wrap) return;
    if (state.probLocked) {
      wrap.innerHTML = `
        <div class="paywall-wrap" style="min-height:176px;">
          <div class="paywall-blurred" aria-hidden="true" style="display:flex; flex-direction:column; gap:8px;">
            ${state.btcMarkets.slice(0, 3).map(m => buildMarketRowHtml(m, false)).join('')}
          </div>
          <div class="paywall-overlay" style="padding:14px;">
            <div style="text-align:center;">
              <div style="font-size:0.84rem; font-weight:500; color:var(--text-primary); margin-bottom:10px;">Live Bitcoin Odds &mdash; Subscriber Only</div>
              <button type="button" class="btn-solid-gold" data-open-pricing="bundle_monthly" style="padding:8px 16px; font-size:0.78rem;">Unlock Probability &rarr;</button>
            </div>
          </div>
        </div>`;
      return;
    }
    wrap.innerHTML = state.btcMarkets.slice(0, 4).map(m => buildMarketRowHtml(m, false)).join('');
  }

  function renderMarketPickerList() {
    const list = $('market-picker-list');
    if (!list) return;

    const q = state.pickerSearch.trim().toLowerCase();
    const filtered = state.btcMarkets.filter(m => {
      if (state.pickerDirFilter !== 'all' && m.direction !== state.pickerDirFilter) return false;
      if (q && !`${m.shortLabel} ${m.question} ${m.eventTitle}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const activeId = state.selectedMarket?.id;
    if (!filtered.length) {
      list.innerHTML = '<div style="padding:20px; text-align:center; color:var(--text-muted);">No matching Bitcoin markets found.</div>';
      return;
    }

    list.innerHTML = filtered.slice(0, 40).map(m => buildMarketRowHtml(m, m.id === activeId)).join('');
  }

  function openMarketDetailsModal() {
    const m = state.selectedMarket;
    if (!m) return;

    $('detail-market-title').textContent = m.shortLabel;
    const endDateStr = m.endDate ? new Date(m.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Open';

    $('detail-market-body').innerHTML = `
      <p style="font-size:0.88rem; color:var(--text-secondary); line-height:1.55;">${escapeHtml(m.question)}</p>
      <div class="paper-scenario-grid tabular">
        <div class="paper-scenario-card">
          <div class="scenario-badge">YES Implied</div>
          <div class="scenario-title delta-up">${m.probability.toFixed(1)}%</div>
          <p class="scenario-desc">Orderbook price: $${m.yesPrice.toFixed(3)}</p>
        </div>
        <div class="paper-scenario-card">
          <div class="scenario-badge">NO Implied</div>
          <div class="scenario-title">${m.noProbability.toFixed(1)}%</div>
          <p class="scenario-desc">Orderbook price: $${m.noPrice.toFixed(3)}</p>
        </div>
        <div class="paper-scenario-card">
          <div class="scenario-badge">Total Volume</div>
          <div class="scenario-title">${formatVolumeUsd(m.volume)}</div>
          <p class="scenario-desc">24h Vol: ${formatVolumeUsd(m.volume24hr)}</p>
        </div>
        <div class="paper-scenario-card">
          <div class="scenario-badge">Liquidity</div>
          <div class="scenario-title">${formatVolumeUsd(m.liquidity)}</div>
          <p class="scenario-desc">Resolution: ${escapeHtml(endDateStr)}</p>
        </div>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:8px;">
        <button type="button" class="btn-solid-gold" style="flex:1;" data-close-modal="market-details-modal">
          Close Telemetry
        </button>
      </div>`;

    openModal('market-details-modal');
  }

  // =========================================================================
  // 8. COMMUNITY VIEW (SS 4)
  // =========================================================================
  function renderCommunityDiscussions() {
    const grid = $('community-discussions-grid');
    if (!grid) return;

    grid.innerHTML = COMMUNITY_DISCUSSIONS.map(d => `
      <button type="button" class="editorial-card" data-open-disc="${escapeHtml(d.id)}">
        <div class="editorial-card-bg" style="background-image:url('${escapeHtml(d.image)}');"></div>
        <div class="editorial-card-scrim"></div>
        <div class="editorial-card-content">
          <span class="category-badge">${escapeHtml(d.category)}</span>
          <h3 class="editorial-card-title">${escapeHtml(d.title)}</h3>
          <div class="editorial-card-footer">
            <div class="editorial-meta">
              <span class="editorial-meta-item">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 10.5a1.5 1.5 0 0 1-1.5 1.5H5l-3 2.5V3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5z"/></svg>
                ${d.comments}
              </span>
              <span class="editorial-meta-item">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/></svg>
                ${escapeHtml(d.views)}
              </span>
            </div>
            <div style="display:inline-flex; align-items:center; gap:10px;">
              <span style="font-size:0.74rem; color:var(--text-muted);">${escapeHtml(d.timeAgo)}</span>
              <span class="arrow-circle" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8h10M9 4l4 4-4 4"/></svg>
              </span>
            </div>
          </div>
        </div>
      </button>`).join('');
  }

  function openDiscussionModal(discId) {
    const d = COMMUNITY_DISCUSSIONS.find(x => x.id === discId);
    if (!d) return;
    $('disc-modal-cat').textContent = d.category.toUpperCase();
    $('disc-modal-title').textContent = d.title;
    $('disc-modal-summary').textContent = d.summary;
    $('disc-modal-channel').textContent = d.channel;
    openModal('discussion-modal');
  }

  // =========================================================================
  // 9. EVENT BINDINGS & INIT
  // =========================================================================
  function bindEvents() {
    // View navigation
    document.addEventListener('click', (e) => {
      const navTrigger = e.target.closest('[data-nav]');
      if (navTrigger) {
        e.preventDefault();
        navigateTo(navTrigger.dataset.nav);
        return;
      }

      // Open paper reader
      const paperTrigger = e.target.closest('[data-open-paper]');
      if (paperTrigger) {
        openPaperReader(paperTrigger.dataset.openPaper);
        return;
      }

      // Select BTC market from matrix or picker or home
      const btcTrigger = e.target.closest('[data-select-btc]');
      if (btcTrigger) {
        if (state.probLocked) {
          openModal('pricing-modal');
          return;
        }
        const m = state.btcMarkets.find(x => x.id === btcTrigger.dataset.selectBtc);
        if (m) {
          closeModal('market-picker-modal');
          if (state.activeView !== 'probability') navigateTo('probability');
          selectBitcoinMarket(m);
        }
        return;
      }

      // Open Pricing modal
      const pricingTrigger = e.target.closest('[data-open-pricing]');
      if (pricingTrigger) {
        closeDrawer();
        closeModal('paper-reader-modal');
        closeModal('account-modal');
        openModal('pricing-modal');
        return;
      }

      // Open Auth modal
      const authTrigger = e.target.closest('[data-open-auth]');
      if (authTrigger) {
        closeModal('paper-reader-modal');
        openAuthModal(authTrigger.dataset.openAuth || 'login');
        return;
      }

      // Buy Subscription Plan
      const buyTrigger = e.target.closest('[data-buy-plan]');
      if (buyTrigger) {
        startPlanCheckout(buyTrigger.dataset.buyPlan);
        return;
      }

      // Community discussion card
      const discTrigger = e.target.closest('[data-open-disc]');
      if (discTrigger) {
        openDiscussionModal(discTrigger.dataset.openDisc);
        return;
      }

      // Modal close buttons
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      // Click backdrop to close modal
      if (e.target.classList.contains('modal-overlay')) {
        closeModal(e.target.id);
        return;
      }
      if (e.target.id === 'menu-drawer') {
        closeDrawer();
      }
    });

    // ESC closes modals/drawer
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay.open').forEach(m => closeModal(m.id));
        closeDrawer();
      }
    });

    // Drawer buttons
    $('open-drawer-btn')?.addEventListener('click', openDrawer);
    $('close-drawer-btn')?.addEventListener('click', closeDrawer);

    // Currency switcher (IDR / USD)
    document.querySelectorAll('.currency-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.currency = btn.dataset.currency;
        document.querySelectorAll('.currency-btn').forEach(b => {
          const active = b.dataset.currency === state.currency;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderPortfolioUI();
      });
    });

    // Portfolio timeframe pills
    document.querySelectorAll('[data-pf-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pfRange = btn.dataset.pfRange;
        document.querySelectorAll('[data-pf-range]').forEach(b => b.classList.toggle('active', b === btn));
        drawPortfolioChart();
      });
    });

    // Portfolio Details toggle
    $('toggle-pf-details-btn')?.addEventListener('click', () => {
      const panel = $('pf-details-panel');
      if (!panel) return;
      const isHidden = panel.style.display === 'none';
      panel.style.display = isHidden ? 'block' : 'none';
      if (isHidden) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    // Portfolio Detail Tabs (Holdings vs Ledger)
    document.querySelectorAll('[data-pf-detail-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.pfDetailTab;
        document.querySelectorAll('[data-pf-detail-tab]').forEach(b => b.classList.toggle('active', b === btn));
        $('pf-detail-holdings').style.display = tab === 'holdings' ? 'block' : 'none';
        $('pf-detail-ledger').style.display = tab === 'ledger' ? 'block' : 'none';
      });
    });

    // Ledger filter pills
    document.querySelectorAll('[data-tx-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pfTxFilter = btn.dataset.txFilter;
        document.querySelectorAll('[data-tx-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderLedgerTable(state.portfolio?.transactions || []);
      });
    });

    // Research category pills
    document.querySelectorAll('[data-research-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.researchCat = btn.dataset.researchCat;
        document.querySelectorAll('[data-research-cat]').forEach(b => b.classList.toggle('active', b === btn));
        renderResearchCards();
      });
    });

    $('research-view-all-btn')?.addEventListener('click', () => {
      state.researchShowAll = !state.researchShowAll;
      renderResearchCards();
    });

    $('open-upload-research-btn')?.addEventListener('click', () => openModal('upload-research-modal'));
    $('upload-research-form')?.addEventListener('submit', handleUploadResearchSubmit);
    $('export-papers-json-btn')?.addEventListener('click', exportResearchJson);

    // Reader action buttons
    $('reader-copy-btn')?.addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}?paper=${encodeURIComponent(state.openPaperId || '')}#research`;
      navigator.clipboard?.writeText(url);
      showToast('Research link copied!');
    });
    $('reader-print-btn')?.addEventListener('click', () => window.print());

    // Stay Informed / Subscribe -> opens Membership Pricing directly
    $('open-subscribe-btn')?.addEventListener('click', () => openModal('pricing-modal'));
    $('subscribe-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      $('subscribe-form').reset();
      closeModal('subscribe-modal');
      showToast('Subscribed to Almere Research updates!');
    });

    // Header Account Button
    $('header-account-btn')?.addEventListener('click', () => {
      if (state.user) {
        renderAccountModal();
        openModal('account-modal');
      } else {
        openAuthModal('login');
      }
    });

    // Auth Modal Tabs & Form
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
    });
    $('auth-form')?.addEventListener('submit', handleAuthSubmit);
    $('logout-btn')?.addEventListener('click', handleLogout);

    // Manual QRIS Checkout Form & Proof Upload
    $('copy-qris-amount-btn')?.addEventListener('click', () => {
      if (!state.activeQrisOrder) return;
      navigator.clipboard?.writeText(String(state.activeQrisOrder.payableAmountIdr));
      showToast(`Nominal Rp ${state.activeQrisOrder.payableAmountIdr.toLocaleString('id-ID')} disalin!`);
    });
    $('qris-proof-file')?.addEventListener('change', handleProofFileSelect);
    $('qris-proof-form')?.addEventListener('submit', handleSubmitProof);

    // Admin Command Center Controls
    $('acc-open-admin-btn')?.addEventListener('click', () => {
      closeModal('account-modal');
      navigateTo('admin');
    });
    $('admin-refresh-btn')?.addEventListener('click', () => {
      loadAdminDashboard();
      showToast('Memuat ulang data Admin...');
    });
    $('admin-upload-research-shortcut')?.addEventListener('click', () => openModal('upload-research-modal'));
    $('admin-grant-form')?.addEventListener('submit', handleAdminManualGrant);
    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.adminTab = btn.dataset.adminTab;
        document.querySelectorAll('[data-admin-tab]').forEach(b => b.classList.toggle('active', b === btn));
        renderAdminOrdersOrMembers();
      });
    });

    // Delegated Admin Actions (ACC / Tolak / Proof Lightbox)
    document.addEventListener('click', (e) => {
      const approveBtn = e.target.closest('[data-admin-approve]');
      if (approveBtn) {
        handleAdminReview(approveBtn.dataset.adminApprove, 'approve');
        return;
      }
      const rejectBtn = e.target.closest('[data-admin-reject]');
      if (rejectBtn) {
        handleAdminReview(rejectBtn.dataset.adminReject, 'reject');
        return;
      }
      const thumb = e.target.closest('[data-zoom-proof]');
      if (thumb) {
        const ord = (state.adminData?.orders || []).find(o => o.orderId === thumb.dataset.zoomProof);
        if (ord && ord.proofImage) {
          $('lightbox-order-title').textContent = `${ord.orderId} · Rp ${ord.payableAmountIdr.toLocaleString('id-ID')}`;
          $('lightbox-proof-img').src = ord.proofImage;
          openModal('proof-lightbox-modal');
        }
      }
    });

    // Probability timeframe pills
    document.querySelectorAll('[data-prob-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.probLocked) { openModal('pricing-modal'); return; }
        state.probRange = btn.dataset.probRange;
        document.querySelectorAll('[data-prob-range]').forEach(b => b.classList.toggle('active', b === btn));
        if (state.selectedMarket) {
          loadProbabilityHistory(state.selectedMarket.tokenId, state.probRange);
        }
      });
    });

    // Probability direction filter (Matrix)
    document.querySelectorAll('[data-btc-dir]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.probLocked) { openModal('pricing-modal'); return; }
        state.probDirFilter = btn.dataset.btcDir;
        document.querySelectorAll('[data-btc-dir]').forEach(b => b.classList.toggle('active', b === btn));
        renderBtcMatrix();
      });
    });

    // Probability Picker modal
    const openPicker = () => {
      if (state.probLocked) {
        openModal('pricing-modal');
        return;
      }
      renderMarketPickerList();
      openModal('market-picker-modal');
    };
    $('open-market-picker-btn')?.addEventListener('click', openPicker);
    $('open-all-markets-btn')?.addEventListener('click', openPicker);

    $('market-picker-search')?.addEventListener('input', (e) => {
      state.pickerSearch = e.target.value;
      renderMarketPickerList();
    });

    document.querySelectorAll('[data-picker-dir]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pickerDirFilter = btn.dataset.pickerDir;
        document.querySelectorAll('[data-picker-dir]').forEach(b => b.classList.toggle('active', b === btn));
        renderMarketPickerList();
      });
    });

    $('prob-refresh-btn')?.addEventListener('click', () => {
      loadPolymarketBitcoin(true);
      showToast('Refreshing live Bitcoin probability data...');
    });

    $('prob-info-tip')?.addEventListener('click', () => {
      showToast('Implied probability derived directly from live Bitcoin prediction market orderbooks.');
    });

    // Canvas hover tooltips
    bindCanvasHover(
      'portfolio-chart',
      'pf-chart-tooltip',
      () => state.pfChartSeries,
      drawPortfolioChart,
      (lbl, val) => `${lbl} · ${state.currency === 'IDR' ? 'Rp ' + Math.round(val).toLocaleString('en-US') : '$' + Math.round(val).toLocaleString('en-US')}`
    );

    bindCanvasHover(
      'probability-chart',
      'prob-chart-tooltip',
      getProbabilitySeries,
      drawProbabilityChart,
      (lbl, val) => `${lbl} · ${val.toFixed(1)}%`
    );

    // Handle browser back/forward
    window.addEventListener('popstate', () => {
      navigateTo(detectInitialView(), false);
    });

    // Resize redraw (debounced)
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.activeView === 'portfolio') drawPortfolioChart();
        if (state.activeView === 'probability') {
          drawProbabilityChart();
          drawProbabilitySparkline();
        }
      }, 120);
    });
  }

  // =========================================================================
  // 9B. AUTH, SUBSCRIPTION ENTITLEMENTS & MIDTRANS SNAP CHECKOUT
  // =========================================================================
  function formatExpiryDate(iso) {
    if (!iso) return 'Belum aktif';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Aktif';
    return 'Aktif hingga ' + d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function syncMembershipUI() {
    const btn = $('header-account-btn');
    const lbl = $('header-account-label');
    const ent = state.entitlements;

    if (btn && lbl) {
      if (state.user) {
        btn.classList.add('is-member');
        const tag = ent.isAdmin
          ? 'Admin'
          : ((ent.hasResearch && ent.hasProbability) ? 'Bundle' : (ent.hasResearch || ent.hasProbability ? 'PRO' : 'Member'));
        const shortName = (state.user.name || state.user.email.split('@')[0]).slice(0, 10);
        lbl.innerHTML = `<span class="member-dot" aria-hidden="true"></span><span class="acc-name-desktop">${escapeHtml(shortName)} &middot; </span><span>${tag}</span>`;
      } else {
        btn.classList.remove('is-member');
        lbl.textContent = 'Sign In';
      }
    }

    // Upload Research & Admin Panel buttons strictly visible to Admin only
    const uploadBtn = $('open-upload-research-btn');
    if (uploadBtn) uploadBtn.style.display = ent.isAdmin ? 'inline-flex' : 'none';

    const drawerAdminBtn = $('drawer-admin-btn');
    if (drawerAdminBtn) drawerAdminBtn.style.display = ent.isAdmin ? 'flex' : 'none';

    const accAdminBtn = $('acc-open-admin-btn');
    if (accAdminBtn) accAdminBtn.style.display = ent.isAdmin ? 'inline-flex' : 'none';

    // Unlock CTA on Research header hidden when already entitled
    const unlockBtn = $('research-unlock-header-btn');
    if (unlockBtn) unlockBtn.style.display = ent.hasResearch ? 'none' : 'inline-flex';
  }

  function formatOrderStatusBadge(status) {
    if (status === 'paid') return { cls: 'status-pill-active', text: 'AKTIF / PAID' };
    if (status === 'waiting_verification') return { cls: 'status-pill-waiting', text: 'MENUNGGU ACC' };
    if (status === 'rejected') return { cls: 'status-pill-rejected', text: 'DITOLAK' };
    return { cls: 'status-pill-locked', text: 'BELUM UPLOAD BUKTI' };
  }

  function renderAccountModal() {
    if (!state.user) return;
    const ent = state.entitlements;
    $('acc-user-name').textContent = state.user.name || 'Member Account';
    $('acc-user-email').textContent = `${state.user.email}${ent.isAdmin ? ' · Admin' : ''}`;

    const accAdminBtn = $('acc-open-admin-btn');
    if (accAdminBtn) accAdminBtn.style.display = ent.isAdmin ? 'inline-flex' : 'none';

    const resBadge = $('acc-research-badge');
    const resExp = $('acc-research-exp');
    if (ent.hasResearch) {
      resBadge.className = 'status-pill-active';
      resBadge.textContent = ent.isAdmin ? 'Admin' : 'Active';
      resExp.textContent = ent.isAdmin ? 'Akses penuh permanen' : formatExpiryDate(ent.researchExpiresAt);
    } else {
      resBadge.className = 'status-pill-locked';
      resBadge.textContent = 'Locked';
      resExp.textContent = 'Mulai Rp 15.000/minggu atau Bundle Rp 25.000/bulan';
    }

    const probBadge = $('acc-prob-badge');
    const probExp = $('acc-prob-exp');
    if (ent.hasProbability) {
      probBadge.className = 'status-pill-active';
      probBadge.textContent = ent.isAdmin ? 'Admin' : 'Active';
      probExp.textContent = ent.isAdmin ? 'Akses penuh permanen' : formatExpiryDate(ent.probabilityExpiresAt);
    } else {
      probBadge.className = 'status-pill-locked';
      probBadge.textContent = 'Locked';
      probExp.textContent = 'Mulai Rp 15.000/minggu atau Bundle Rp 25.000/bulan';
    }

    const ordersWrap = $('acc-orders-wrap');
    const ordersList = $('acc-orders-list');
    if (ordersWrap && ordersList && Array.isArray(state.orders) && state.orders.length) {
      ordersWrap.style.display = 'block';
      ordersList.innerHTML = state.orders.slice(0, 5).map(o => {
        const badge = formatOrderStatusBadge(o.status);
        const nominal = Number(o.payableAmountIdr || o.amountIdr || 0).toLocaleString('id-ID');
        const noteLine = o.adminNote ? `<div style="font-size:0.7rem; color:var(--text-secondary); margin-top:2px;">Catatan Admin: ${escapeHtml(o.adminNote)}</div>` : '';
        return `
          <div class="sub-status-row" style="padding:10px 12px;">
            <div>
              <div style="font-size:0.82rem; font-weight:500;">${escapeHtml(o.planName)} &middot; Rp ${nominal}</div>
              <div class="font-mono" style="font-size:0.68rem; color:var(--text-muted);">${escapeHtml(o.orderId)}</div>
              ${noteLine}
            </div>
            <span class="${badge.cls}">${badge.text}</span>
          </div>`;
      }).join('');
    } else if (ordersWrap) {
      ordersWrap.style.display = 'none';
    }
  }

  function openAuthModal(mode = 'login') {
    switchAuthTab(mode);
    const errBox = $('auth-error-box');
    if (errBox) { errBox.textContent = ''; errBox.classList.remove('visible'); }
    openModal('auth-modal');
  }

  function switchAuthTab(mode) {
    state.authMode = mode === 'register' ? 'register' : 'login';
    document.querySelectorAll('[data-auth-tab]').forEach(b => {
      b.classList.toggle('active', b.dataset.authTab === state.authMode);
    });
    const isReg = state.authMode === 'register';
    $('auth-name-field').style.display = isReg ? 'flex' : 'none';
    $('auth-modal-title').textContent = isReg ? 'Create Member Account' : 'Sign In to Almere & Co.';
    $('auth-submit-btn').textContent = isReg ? 'Create Account →' : 'Sign In →';
    $('auth-password').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errBox = $('auth-error-box');
    const submitBtn = $('auth-submit-btn');
    errBox.classList.remove('visible');

    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const name = $('auth-name').value.trim();

    const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const prevText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Processing...';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, password, name })
      });
      const rawText = await res.text();
      let data = {};
      try { data = JSON.parse(rawText); } catch { data = { error: 'Server sedang memuat atau DATABASE_URL belum terhubung di Vercel.' }; }
      if (!res.ok) {
        throw new Error(data.error || 'Autentikasi gagal.');
      }

      state.user = data.user;
      state.entitlements = data.entitlements || state.entitlements;
      state.orders = data.orders || [];
      syncMembershipUI();

      $('auth-form').reset();
      closeModal('auth-modal');
      showToast(state.authMode === 'register' ? 'Akun berhasil dibuat!' : 'Berhasil masuk!');

      // Reload gated resources with fresh authenticated session
      await Promise.all([loadResearchPapers(), loadPolymarketBitcoin(false, true)]);
      if (state.activeView === 'admin') {
        loadAdminDashboard();
      }

      // Resume checkout seamlessly if user clicked a subscription plan first
      if (state.pendingPlanId) {
        const planToBuy = state.pendingPlanId;
        state.pendingPlanId = null;
        startPlanCheckout(planToBuy);
      }
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.add('visible');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevText;
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (_) {}
    state.user = null;
    state.orders = [];
    state.entitlements = {
      isAdmin: false,
      hasResearch: false,
      hasProbability: false,
      researchExpiresAt: null,
      probabilityExpiresAt: null,
      activeSubscriptions: []
    };
    syncMembershipUI();
    closeModal('account-modal');
    showToast('Berhasil keluar dari akun.');
    await Promise.all([loadResearchPapers(), loadPolymarketBitcoin(false, true)]);
  }

  async function loadPaymentConfig() {
    try {
      const res = await fetch('/api/payments/config');
      if (!res.ok) return;
      state.paymentConfig = await res.json();

      // Dynamically inject official Midtrans Snap JS if clientKey is configured
      if (state.paymentConfig.configured && state.paymentConfig.snapJsUrl && state.paymentConfig.clientKey) {
        if (!document.querySelector('script[data-midtrans-snap]')) {
          const s = document.createElement('script');
          s.src = state.paymentConfig.snapJsUrl;
          s.setAttribute('data-client-key', state.paymentConfig.clientKey);
          s.setAttribute('data-midtrans-snap', 'true');
          document.head.appendChild(s);
        }
      }
    } catch (_) {}
  }

  async function refreshSessionAndContent() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        state.user = data.user || null;
        state.entitlements = data.entitlements || state.entitlements;
        state.orders = data.orders || [];
      }
    } catch (_) {}

    syncMembershipUI();
    await Promise.all([loadResearchPapers(), loadPolymarketBitcoin(false, true)]);
  }

  async function startPlanCheckout(planId) {
    if (!state.user) {
      state.pendingPlanId = planId;
      closeModal('pricing-modal');
      openAuthModal('register');
      showToast('Daftar atau masuk dulu untuk melanjutkan pembayaran QRIS.');
      return;
    }

    showToast('Menyiapkan tagihan QRIS DANA Bisnis...');

    try {
      const res = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ planId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal membuat tagihan QRIS.');
      }

      closeModal('pricing-modal');

      state.activeQrisOrder = data;
      state.proofDataUrl = '';

      $('qris-plan-title').textContent = `${data.plan?.name || planId} (${data.plan?.durationDays || 30} Hari)`;
      $('qris-order-id').textContent = data.orderId;
      $('qris-payable-amount').textContent = `Rp ${Number(data.payableAmountIdr || data.amountIdr).toLocaleString('id-ID')}`;
      $('qris-code-note').textContent = `Rp ${Number(data.amountIdr).toLocaleString('id-ID')} + kode unik ${data.uniqueCode} (agar cepat diverifikasi)`;
      $('qris-payer-name').value = state.user?.name || '';
      $('qris-payer-note').value = '';
      $('qris-proof-file').value = '';
      $('qris-proof-preview').style.display = 'none';
      $('qris-proof-label').textContent = 'Klik untuk pilih screenshot bukti bayar (JPG / PNG)';
      $('qris-error-box').classList.remove('visible');

      openModal('qris-checkout-modal');
    } catch (err) {
      showToast(err.message || 'Gagal memulai checkout QRIS.');
    }
  }

  function compressProofImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 960;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        img.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Gagal membaca file bukti transfer.'));
      reader.readAsDataURL(file);
    });
  }

  async function handleProofFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const errBox = $('qris-error-box');
    errBox.classList.remove('visible');

    try {
      const dataUrl = await compressProofImage(file);
      state.proofDataUrl = dataUrl;
      const preview = $('qris-proof-preview');
      preview.src = dataUrl;
      preview.style.display = 'block';
      $('qris-proof-label').textContent = `Bukti dipilih: ${file.name}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.add('visible');
    }
  }

  async function handleSubmitProof(e) {
    e.preventDefault();
    if (!state.activeQrisOrder?.orderId) return;
    const errBox = $('qris-error-box');
    const submitBtn = $('qris-submit-proof-btn');
    errBox.classList.remove('visible');

    const payerName = $('qris-payer-name').value.trim();
    const payerNote = $('qris-payer-note').value.trim();
    if (!state.proofDataUrl) {
      errBox.textContent = 'Mohon unggah screenshot bukti transfer QRIS terlebih dahulu.';
      errBox.classList.add('visible');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Mengirim Bukti...';

    try {
      const res = await fetch('/api/payments/submit-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          orderId: state.activeQrisOrder.orderId,
          payerName,
          payerNote,
          proofImage: state.proofDataUrl
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim bukti pembayaran.');

      state.orders = data.orders || state.orders;
      state.activeQrisOrder = null;
      state.proofDataUrl = '';
      closeModal('qris-checkout-modal');
      showToast('Bukti terkirim! Menunggu ACC Admin — cek status di akunmu.');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.add('visible');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Saya Sudah Bayar — Kirim Bukti →';
    }
  }

  // =========================================================================
  // 9C. ADMIN COMMAND CENTER (REVENUE STATS, ACC / REJECT QRIS, MANUAL GRANT)
  // =========================================================================
  async function loadAdminDashboard() {
    const guardBox = $('admin-guard-box');
    const mainBox = $('admin-main-content');
    if (!guardBox || !mainBox) return;

    if (!state.entitlements.isAdmin) {
      guardBox.style.display = 'block';
      mainBox.style.display = 'none';
      return;
    }

    guardBox.style.display = 'none';
    mainBox.style.display = 'block';

    try {
      const res = await fetch('/api/admin/overview?v=' + Date.now(), { credentials: 'same-origin' });
      if (!res.ok) {
        if (res.status === 403) {
          guardBox.style.display = 'block';
          mainBox.style.display = 'none';
        }
        return;
      }
      state.adminData = await res.json();
      renderAdminDashboard();
    } catch (err) {
      showToast('Gagal memuat data Admin: ' + err.message);
    }
  }

  function renderAdminDashboard() {
    const d = state.adminData;
    if (!d) return;
    const s = d.stats || {};

    $('adm-kpi-total-rev').textContent = `Rp ${Number(s.totalRevenueIdr || 0).toLocaleString('id-ID')}`;
    $('adm-kpi-paid-count').textContent = `${s.paidCount || 0} order lunas`;
    $('adm-kpi-month-rev').textContent = `Rp ${Number(s.monthRevenueIdr || 0).toLocaleString('id-ID')}`;
    $('adm-kpi-today-rev').textContent = `Hari ini: Rp ${Number(s.todayRevenueIdr || 0).toLocaleString('id-ID')}`;
    $('adm-kpi-waiting').textContent = String(s.waitingAccCount || 0);
    $('adm-kpi-awaiting-proof').textContent = `${s.awaitingProofCount || 0} belum upload bukti`;
    $('adm-kpi-active-members').textContent = String(s.activeMembersCount || 0);
    $('adm-kpi-total-users').textContent = `${s.totalUsersCount || 0} total akun`;
    $('adm-tab-waiting-badge').textContent = String(s.waitingAccCount || 0);

    // Plan breakdown bars
    const breakdownEl = $('admin-plan-breakdown');
    const plans = [
      { id: 'bundle_monthly', name: 'All-Access Bundle (Rp 25rb/bln)' },
      { id: 'research_weekly', name: 'Research Pass (Rp 15rb/mgg)' },
      { id: 'probability_weekly', name: 'Probability Pass (Rp 15rb/mgg)' }
    ];
    const totalRev = Math.max(1, s.totalRevenueIdr || 0);
    const map = new Map((d.planBreakdown || []).map(p => [p.plan, p]));

    breakdownEl.innerHTML = plans.map(pl => {
      const rec = map.get(pl.id) || { count: 0, revenueIdr: 0 };
      const pct = s.totalRevenueIdr > 0 ? Math.round((rec.revenueIdr / totalRev) * 100) : 0;
      return `
        <div>
          <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:5px;">
            <span style="color:var(--text-primary);">${escapeHtml(pl.name)}</span>
            <span class="tabular" style="color:var(--gold-light); font-weight:600;">Rp ${rec.revenueIdr.toLocaleString('id-ID')} <span style="color:var(--text-muted); font-weight:400;">(${rec.count}x)</span></span>
          </div>
          <div class="btc-prob-bar-track" style="height:6px;">
            <div class="btc-prob-bar-fill" style="width:${Math.max(pct, rec.count > 0 ? 4 : 0)}%;"></div>
          </div>
        </div>`;
    }).join('');

    drawAdminRevenueChart();
    renderAdminOrdersOrMembers();
  }

  function drawAdminRevenueChart() {
    const canvas = $('admin-revenue-chart');
    const series = state.adminData?.monthlySeries || [];
    if (!canvas || !series.length) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const pad = { top: 24, right: 16, bottom: 30, left: 54 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    const maxVal = Math.max(...series.map(s => s.revenue), 50000);

    // Grid lines
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const val = (maxVal / 3) * i;
      const y = pad.top + plotH - (val / maxVal) * plotH;
      ctx.strokeStyle = 'rgba(255,255,255,0.065)';
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.fillText(formatCompactMoney(val, true), pad.left - 8, y);
    }

    // Gold bars
    const slotW = plotW / series.length;
    const barW = Math.min(44, slotW * 0.56);

    series.forEach((item, idx) => {
      const barH = Math.max(item.revenue > 0 ? 6 : 2, (item.revenue / maxVal) * plotH);
      const x = pad.left + idx * slotW + (slotW - barW) / 2;
      const y = pad.top + plotH - barH;

      const grad = ctx.createLinearGradient(0, y, 0, pad.top + plotH);
      grad.addColorStop(0, '#e2c997');
      grad.addColorStop(1, 'rgba(201, 169, 110, 0.25)');
      ctx.fillStyle = item.revenue > 0 ? grad : 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]) : ctx.rect(x, y, barW, barH);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(item.label, x + barW / 2, pad.top + plotH + 10);
    });
  }

  function renderAdminOrdersOrMembers() {
    const listEl = $('admin-orders-list');
    const d = state.adminData;
    if (!listEl || !d) return;

    if (state.adminTab === 'members') {
      const members = d.activeMembers || [];
      if (!members.length) {
        listEl.innerHTML = '<div style="padding:22px; text-align:center; color:var(--text-muted); font-size:0.86rem;">Belum ada member aktif saat ini.</div>';
        return;
      }
      listEl.innerHTML = members.map(m => `
        <div class="admin-order-card">
          <div>
            <div style="font-weight:600; font-size:0.92rem; color:var(--text-primary);">${escapeHtml(m.userName || m.userEmail)}</div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(m.userEmail)}</div>
            <div class="font-mono" style="font-size:0.7rem; color:var(--text-muted); margin-top:4px;">Order: ${escapeHtml(m.orderId || 'Manual')}</div>
          </div>
          <div>
            <span class="status-pill-active">${escapeHtml(m.planName)}</span>
          </div>
          <div style="text-align:right; font-size:0.78rem; color:var(--gold-light);">
            ${escapeHtml(formatExpiryDate(m.expiresAt))}
          </div>
        </div>`).join('');
      return;
    }

    let orders = d.orders || [];
    if (state.adminTab === 'waiting') {
      orders = orders.filter(o => o.status === 'waiting_verification' || o.status === 'pending');
    } else if (state.adminTab === 'paid') {
      orders = orders.filter(o => o.status === 'paid');
    } else if (state.adminTab === 'rejected') {
      orders = orders.filter(o => o.status === 'rejected');
    }

    if (!orders.length) {
      listEl.innerHTML = '<div style="padding:24px; text-align:center; color:var(--text-muted); font-size:0.86rem;">Tidak ada order pada filter ini.</div>';
      return;
    }

    listEl.innerHTML = orders.map(o => {
      const badge = formatOrderStatusBadge(o.status);
      const dateStr = o.createdAt ? new Date(o.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const canReview = o.status !== 'paid';
      const thumbHtml = o.proofImage
        ? `<img src="${escapeHtml(o.proofImage)}" alt="Bukti QRIS" class="admin-proof-thumb" data-zoom-proof="${escapeHtml(o.orderId)}" title="Klik untuk perbesar bukti transfer">`
        : `<div style="width:82px; height:82px; border-radius:10px; border:1px dashed rgba(255,255,255,0.14); display:flex; align-items:center; justify-content:center; font-size:0.68rem; color:var(--text-muted); text-align:center; padding:6px;">Belum ada bukti</div>`;

      return `
        <div class="admin-order-card ${o.status === 'waiting_verification' ? 'waiting' : ''}">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:5px;">
              <span class="${badge.cls}">${badge.text}</span>
              <span class="font-mono" style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(o.orderId)}</span>
              <span style="font-size:0.72rem; color:var(--text-muted);">&middot; ${escapeHtml(dateStr)}</span>
            </div>
            <div style="font-weight:600; font-size:0.95rem; color:var(--text-primary);">
              ${escapeHtml(o.planName)} &mdash; <span class="tabular" style="color:var(--gold-light);">Rp ${o.payableAmountIdr.toLocaleString('id-ID')}</span>
            </div>
            <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:3px;">
              Member: <strong>${escapeHtml(o.userName)}</strong> (${escapeHtml(o.userEmail)})
            </div>
            ${o.payerName ? `<div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">Pengirim: <strong>${escapeHtml(o.payerName)}</strong>${o.payerNote ? ' · ' + escapeHtml(o.payerNote) : ''}</div>` : ''}
            ${o.adminNote ? `<div style="font-size:0.74rem; color:var(--text-muted); margin-top:3px;">Catatan Admin: ${escapeHtml(o.adminNote)}</div>` : ''}
          </div>

          <div>${thumbHtml}</div>

          <div style="display:flex; flex-direction:column; gap:8px; min-width:142px;">
            ${canReview ? `
              <button type="button" class="btn-approve" data-admin-approve="${escapeHtml(o.orderId)}">ACC &amp; Aktifkan &#10003;</button>
              <button type="button" class="btn-reject" data-admin-reject="${escapeHtml(o.orderId)}">Tolak &times;</button>
            ` : `<span style="font-size:0.76rem; color:var(--positive); text-align:right;">Terverifikasi &#10003;</span>`}
          </div>
        </div>`;
    }).join('');
  }

  async function handleAdminReview(orderId, action) {
    let adminNote = '';
    if (action === 'reject') {
      const reason = window.prompt('Alasan penolakan (opsional, terlihat oleh member):', 'Nominal / bukti transfer belum cocok.');
      if (reason === null) return;
      adminNote = reason;
    }

    try {
      const res = await fetch('/api/admin/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ orderId, action, adminNote })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memproses order.');

      showToast(action === 'approve' ? `Order ${orderId} di-ACC! Akses member otomatis aktif.` : `Order ${orderId} ditolak.`);
      await loadAdminDashboard();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleAdminManualGrant(e) {
    e.preventDefault();
    const email = $('adm-grant-email').value.trim();
    const planId = $('adm-grant-plan').value;
    const note = $('adm-grant-note').value.trim();

    try {
      const res = await fetch('/api/admin/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, planId, note })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengaktifkan paket.');

      $('admin-grant-form').reset();
      showToast(`Berhasil mengaktifkan ${data.planName} untuk ${data.memberEmail}!`);
      await loadAdminDashboard();
    } catch (err) {
      showToast(err.message);
    }
  }

  // =========================================================================
  // 10. BOOTSTRAP
  // =========================================================================
  async function init() {
    bindEvents();
    renderCommunityDiscussions();
    navigateTo(detectInitialView(), false);

    // Bootstrap auth session + payment config first so gated endpoints know entitlements
    await Promise.all([
      loadPaymentConfig(),
      (async () => {
        try {
          const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
          if (res.ok) {
            const data = await res.json();
            state.user = data.user || null;
            state.entitlements = data.entitlements || state.entitlements;
            state.orders = data.orders || [];
          }
        } catch (_) {}
        syncMembershipUI();
      })()
    ]);

    // Load all live data feeds in parallel
    loadPortfolioData();
    loadResearchPapers();
    loadPolymarketBitcoin(false);
    if (state.activeView === 'admin') {
      loadAdminDashboard();
    }

    // Near real-time auto-polling every 30s while tab is visible
    setInterval(() => {
      if (document.hidden) return;
      if ((state.activeView === 'probability' || state.activeView === 'home') && !state.probLocked) {
        loadPolymarketBitcoin(false, true);
      }
      if (state.activeView === 'portfolio' || state.activeView === 'home') {
        fetchLiveMarketTickers();
      }
    }, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
