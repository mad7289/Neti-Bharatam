(() => {
  let currentLanguage = ['en','te','hi'].includes(document.documentElement.lang) ? document.documentElement.lang : 'en';
  document.addEventListener('nb:languagechange', (event) => {
    currentLanguage = event.detail?.language || document.documentElement.lang || 'en';
    // Re-render from the data already loaded; no extra network request is needed.
    if (window.__nbHomepageNewsItems) window.__nbRefreshHomepageNewsLanguage();
    else loadHomepageNews();
    loadLiveMarketFeed();
  });

  // Logo click: smooth-scroll to the top instead of reloading the page.
  document.getElementById('homeLink')?.addEventListener('click', (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('currentYear').textContent = new Date().getFullYear();

  // Homepage news is loaded from Neti Bharatam's own published News Desk articles.
  // Article reading stays on this website; sources are credited within each article.
  const NEWS_API = window.NB_API + '/posts?category=news&view=headlines';
  async function loadHomepageAnnouncement() {
    const box = document.getElementById('homeAnnouncement');
    const text = document.getElementById('homeAnnouncementText');
    if (!box || !text) return;
    try {
      const response = await fetch(window.NB_API + '/announcement');
      if (!response.ok) throw new Error('Announcement unavailable');
      const data = await response.json();
      const content = String(data.announcement?.content || '').trim();
      text.textContent = content;
      box.hidden = !content;
    } catch (error) {
      box.hidden = true;
    }
  }
  const newsList = document.getElementById('latestNewsList');
  const breakingBox = document.getElementById('breakingNews');
  const breakingLink = document.getElementById('breakingLink');
  const breakingMeta = document.getElementById('breakingMeta');
  const breakingLabel = document.getElementById('breakingLabel');
  const newsUpdated = document.getElementById('newsUpdated');

  // Homepage Live Feed: the Worker caches the upstream spot feed and its visibility setting.
  const LIVE_FEED_API = window.NB_API+'/live-feed';
  const liveMarketPanel = document.getElementById('liveMarketFeed');
  const liveMarketBadge = document.getElementById('liveMarketBadge');
  function formatMarketPrice(value, currency, locale) {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value));
  }

  // WTI reference quote from biquote's public USOIL CFD endpoint.
  // Indicative broker-feed CFD quote, not a guaranteed FXCM executable price.
  async function loadWtiQuote() {
    const priceEl = document.getElementById('liveWtiPrice');
    const metaEl = document.getElementById('liveWtiMeta');
    if (!priceEl || !metaEl) return;
    metaEl.textContent = currentLanguage === 'te' ? 'WTI ధరను పొందుతోంది…' : currentLanguage === 'hi' ? 'WTI मूल्य प्राप्त हो रहा है…' : 'Fetching WTI quote…';
    try {
      const response = await fetch('https://biquote.io/api/USOIL', { cache: 'no-store' });
      if (!response.ok) throw new Error('WTI quote unavailable: HTTP ' + response.status);
      const tick = await response.json();
      const price = Number(tick.mid);
      if (!Number.isFinite(price) || price <= 0) throw new Error('Invalid WTI midpoint');
      priceEl.textContent = '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
      const change = Number(tick.dayDiffPercent);
      const changeText = Number.isFinite(change) && String(tick.marketState || '').toLowerCase() !== 'closed'
        ? (change > 0 ? '+' : '') + change.toFixed(2) + '%' : '';
      const age = Number(tick.quoteAgeSeconds);
      const stale = tick.stale === true || (Number.isFinite(age) && age > 300);
      const closed = String(tick.marketState || '').toLowerCase() === 'closed';
      const timestamp = tick.timestamp || tick.lastQuoteAt;
      const stamp = timestamp ? new Date(timestamp) : null;
      const timeText = stamp && !Number.isNaN(stamp.getTime())
        ? stamp.toLocaleTimeString(currentLanguage === 'te' ? 'te-IN' : currentLanguage === 'hi' ? 'hi-IN' : 'en-AE', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })
        : '';
      const stateText = closed
        ? (currentLanguage === 'te' ? 'మార్కెట్ మూసివేసింది · చివరి ధర' : currentLanguage === 'hi' ? 'बाज़ार बंद · पिछली कीमत' : 'Market closed · last quote')
        : stale
          ? (currentLanguage === 'te' ? 'ఆలస్యమైన కోట్' : currentLanguage === 'hi' ? 'विलंबित कोट' : 'Delayed quote')
          : (currentLanguage === 'te' ? 'సూచిక లైవ్ కోట్' : currentLanguage === 'hi' ? 'संकेतात्मक लाइव कोट' : 'Indicative live quote');
      metaEl.textContent = [changeText, stateText, timeText].filter(Boolean).join(' · ');
      metaEl.dataset.stale = String(stale || closed);
    } catch (error) {
      priceEl.textContent = '—';
      metaEl.textContent = currentLanguage === 'te' ? 'WTI ధర అందుబాటులో లేదు' : currentLanguage === 'hi' ? 'WTI मूल्य उपलब्ध नहीं है' : 'WTI quote unavailable — please retry';
      metaEl.dataset.stale = 'true';
      console.error('WTI quote load failed:', error);
    }
  }

  async function loadLiveMarketFeed() {
    if (!liveMarketPanel) return;
    try {
      const response = await fetch(LIVE_FEED_API);
      if (!response.ok) throw new Error('Live market feed unavailable');
      const data = await response.json();
      if (!data.enabled || !data.prices) { liveMarketPanel.hidden = true; return; }
      const p = data.prices;
      document.getElementById('liveUae24').textContent = formatMarketPrice(p.uae_24k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveUae22').textContent = formatMarketPrice(p.uae_22k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveBitcoin').textContent = formatMarketPrice(p.bitcoin_usd, 'USD', 'en-US');
      document.getElementById('liveGoldSpot').textContent = formatMarketPrice(p.gold_usd_oz, 'USD', 'en-US');
      const freshness = String(data.data_state?.status || 'unknown').toLowerCase();
      liveMarketBadge.textContent = freshness === 'fresh' ? (currentLanguage === 'hi' ? 'लाइव' : currentLanguage === 'te' ? 'లైవ్' : 'LIVE') : freshness === 'stale' ? (currentLanguage === 'hi' ? 'विलंबित' : currentLanguage === 'te' ? 'ఆలస్యం' : 'DELAYED') : (currentLanguage === 'hi' ? 'जाँचें' : currentLanguage === 'te' ? 'పరిశీలించండి' : 'CHECK');
      liveMarketBadge.classList.toggle('stale', freshness !== 'fresh');
      const stamp = data.price_as_of || data.updated_at;
      document.getElementById('liveMarketUpdated').textContent = stamp
        ? (currentLanguage === 'te' ? 'ధర సమయం: ' : currentLanguage === 'hi' ? 'कीमत का समय: ' : 'Price time: ') + new Date(stamp).toLocaleTimeString(currentLanguage === 'te' ? 'te-IN' : currentLanguage === 'hi' ? 'hi-IN' : 'en-AE', { hour: '2-digit', minute: '2-digit' })
        : (currentLanguage === 'te' ? 'ధర సమయం అందుబాటులో లేదు' : currentLanguage === 'hi' ? 'कीमत का समय उपलब्ध नहीं है' : 'Price time unavailable');
      liveMarketPanel.dataset.loaded = 'true';
      liveMarketPanel.hidden = false;
      loadWtiQuote();
    } catch (error) {
      // Keep the panel hidden until a valid, enabled feed is received.
      if (!liveMarketPanel.dataset.loaded) liveMarketPanel.hidden = true;
    }
  }


  // Keep displayed headlines compact without inventing or changing reported facts.
  // The current PIB RSS feed supplies headlines and links only, not article text.
  function compactHeadline(value, maxLength = 145) {
    const headline = String(value || '').replace(/\s+/g, ' ').trim();
    if (headline.length <= maxLength) return headline;
    const shortened = headline.slice(0, maxLength - 1);
    const boundary = shortened.lastIndexOf(' ');
    return (boundary > 90 ? shortened.slice(0, boundary) : shortened).trimEnd() + '…';
  }

  function formatNewsDate(value) {
    if (!value) return '';
    const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('Z') ? '' : 'Z'));
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(currentLanguage === 'hi' ? 'hi-IN' : currentLanguage === 'te' ? 'te-IN' : 'en-IN', {
      day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
    });
  }

  function displayHeadline(item) {
    return currentLanguage === 'hi' && item.title_hi ? item.title_hi : currentLanguage === 'te' && item.title_te ? item.title_te : item.title;
  }

  // The current page lives in the URL (?page=N) so refresh and Back keep it.
  let homepageNewsPage = Math.max(1, Number(new URLSearchParams(location.search).get('page')) || 1);
  window.addEventListener('popstate', () => {
    homepageNewsPage = Math.max(1, Number(new URLSearchParams(location.search).get('page')) || 1);
    if (window.__nbHomepageNewsItems) renderHomepageNews(window.__nbHomepageNewsItems);
  });
  const HOMEPAGE_NEWS_PAGE_SIZE = 50;

  function renderHomepageNews(items, updatedAt) {
    if (!newsList) return;
    newsList.replaceChildren();
    const latest = Array.isArray(items) ? items : [];
    window.__nbHomepageNewsItems = latest;
    if (!latest.length) {
      const empty = document.createElement('p');
      empty.className = 'news-loading';
      empty.textContent = currentLanguage === 'te' ? 'ప్రస్తుతం తాజా వార్తలు అందుబాటులో లేవు.' : currentLanguage === 'hi' ? 'अभी कोई नया अपडेट उपलब्ध नहीं है।' : 'No latest updates are available right now.';
      newsList.append(empty);
      if (breakingBox) breakingBox.hidden = true;
      return;
    }

    const newestDate = latest[0].created_at ? new Date(String(latest[0].created_at).replace(' ', 'T') + 'Z') : null;
    const ageMs = newestDate ? Date.now() - newestDate.getTime() : NaN;
    const isRecent = newestDate && !Number.isNaN(newestDate.getTime()) && ageMs >= 0 && ageMs <= 2 * 60 * 60 * 1000;
    if (breakingBox && breakingLink && breakingMeta) {
      breakingBox.hidden = false;
      breakingLabel.textContent = isRecent
        ? (currentLanguage === 'te' ? 'బ్రేకింగ్ న్యూస్' : currentLanguage === 'hi' ? 'ब्रेकिंग न्यूज़' : 'BREAKING NEWS')
        : (currentLanguage === 'te' ? 'తాజా అప్‌డేట్' : currentLanguage === 'hi' ? 'ताज़ा अपडेट' : 'LATEST UPDATE');
      breakingLink.href = 'news-article.html?slug=' + encodeURIComponent(latest[0].slug);
      breakingLink.textContent = displayHeadline(latest[0]);
      breakingLink.title = latest[0].title;
      breakingMeta.textContent = '';
    }

    // The newest headline is already in the Breaking/Latest banner, so the list starts from the second one.
    const listed = latest.slice(1);
    const totalPages = Math.max(1, Math.ceil(listed.length / HOMEPAGE_NEWS_PAGE_SIZE));
    homepageNewsPage = Math.min(Math.max(1, homepageNewsPage), totalPages);
    const pageItems = listed.slice((homepageNewsPage - 1) * HOMEPAGE_NEWS_PAGE_SIZE, homepageNewsPage * HOMEPAGE_NEWS_PAGE_SIZE);
    pageItems.forEach((item, index) => {
      const article = document.createElement('article');
      article.className = 'latest-news-item';
      const number = document.createElement('span');
      number.className = 'latest-news-number';
      number.textContent = String((homepageNewsPage - 1) * HOMEPAGE_NEWS_PAGE_SIZE + index + 1).padStart(2, '0');
      const content = document.createElement('div');
      content.className = 'latest-news-copy';
      const link = document.createElement('a');
      link.href = 'news-article.html?slug=' + encodeURIComponent(item.slug);
      link.textContent = displayHeadline(item);
      link.title = item.title;
      content.append(link);
      article.append(number, content);
      newsList.append(article);
    });

    const pagination = document.getElementById('newsPagination');
    if (pagination) {
      pagination.replaceChildren();
      if (totalPages > 1) {
        const makePageButton = (label, page, disabled, active = false) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.disabled = disabled;
          if (active) button.setAttribute('aria-current', 'page');
          button.addEventListener('click', () => {
            homepageNewsPage = page;
            const next = new URL(location.href);
            if (page > 1) next.searchParams.set('page', String(page)); else next.searchParams.delete('page');
            history.pushState(null, '', next);
            renderHomepageNews(latest);
            document.getElementById('homeNewsTitle')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          pagination.append(button);
        };
        makePageButton(currentLanguage === 'te' ? 'మునుపటి' : currentLanguage === 'hi' ? 'पिछला' : 'Previous', homepageNewsPage - 1, homepageNewsPage === 1);
        for (let page = 1; page <= totalPages; page++) makePageButton(String(page), page, false, page === homepageNewsPage);
        makePageButton(currentLanguage === 'te' ? 'తర్వాత' : currentLanguage === 'hi' ? 'अगला' : 'Next', homepageNewsPage + 1, homepageNewsPage === totalPages);
      }
    }

    const ticker = document.getElementById('trendingTicker');
    if (ticker) {
      ticker.replaceChildren();
      const track = document.createElement('div');
      track.className = 'trending-track';
      const headlines = latest.map(item => displayHeadline(item));
      [0, 1].forEach(() => headlines.forEach((headline, index) => {
        const link = document.createElement('a');
        link.href = 'news-article.html?slug=' + encodeURIComponent(latest[index].slug);
        link.textContent = headline;
        track.append(link);
      }));
      ticker.append(track);
      if (window.NBTickerFit) window.NBTickerFit(track);
    }
  }
  async function loadHomepageNews(event) {
    const fresh = Boolean(event && event.type === 'click');
    if (!newsList) return;
    const refreshButton = document.getElementById('refreshNews');
    if (refreshButton) refreshButton.disabled = true;
    try {
      const response = await fetch(NEWS_API, { cache: fresh ? 'no-cache' : 'default' });
      if (!response.ok) throw new Error('News service unavailable');
      const data = await response.json();
      if (!Array.isArray(data.posts)) throw new Error('Invalid news response');
      renderHomepageNews(data.posts);
      const newest = data.posts[0] || {};
      const stamp = newest.updated_at || newest.created_at || '';
      if (newsUpdated) { newsUpdated.dataset.timestamp = stamp; newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : currentLanguage === 'hi' ? 'अंतिम अपडेट: ' : 'Last updated: ') + formatNewsDate(stamp); }
    } catch (error) {
      if (!newsList.children.length || newsList.querySelector('.news-loading')) {
        const message = document.createElement('p');
        message.className = 'news-loading';
        message.textContent = currentLanguage === 'te' ? 'వార్తలను ఇప్పుడే లోడ్ చేయలేకపోయాం. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.' : currentLanguage === 'hi' ? 'समाचार अभी लोड नहीं हो सके। कृपया थोड़ी देर बाद फिर प्रयास करें।' : 'Could not load news right now. Please try again shortly.';
        newsList.replaceChildren(message);
      }
    } finally {
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  window.__nbRefreshHomepageNewsLanguage = () => {
    if (window.__nbHomepageNewsItems) renderHomepageNews(window.__nbHomepageNewsItems);
    if (newsUpdated) newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : currentLanguage === 'hi' ? 'अंतिम अपडेट: ' : 'Last updated: ') + formatNewsDate(newsUpdated.dataset.timestamp);
  };
  const refreshNewsButton = document.getElementById('refreshNews');
  if (refreshNewsButton) refreshNewsButton.addEventListener('click', loadHomepageNews);
  if (liveMarketPanel) {
    loadLiveMarketFeed();
    window.setInterval(() => { if (document.visibilityState === 'visible') loadLiveMarketFeed(); }, 20 * 60 * 1000);
  }
  loadHomepageAnnouncement();
  if (newsList) {
    loadHomepageNews();
    window.setInterval(() => {
      if (document.visibilityState === 'visible') loadHomepageNews();
    }, 20 * 60 * 1000);
  }


})(); + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const change = Number(tick.dayDiffPercent);
      const changeText = Number.isFinite(change) ? (change > 0 ? '+' : '') + change.toFixed(2) + '%' : '';
      const age = Number(tick.quoteAgeSeconds);
      const stale = tick.stale === true || (Number.isFinite(age) && age > 300);
      const marketClosed = String(tick.marketState || '').toLowerCase() === 'closed';
      const stamp = tick.timestamp ? new Date(tick.timestamp) : null;
      const timeText = stamp && !Number.isNaN(stamp.getTime())
        ? stamp.toLocaleTimeString(currentLanguage === 'te' ? 'te-IN' : currentLanguage === 'hi' ? 'hi-IN' : 'en-AE', { hour: '2-digit', minute: '2-digit' })
        : '';
      const stateText = marketClosed
        ? (currentLanguage === 'te' ? 'మార్కెట్ మూసివేసింది' : currentLanguage === 'hi' ? 'बाज़ार बंद' : 'Market closed · last quote')
        : stale
          ? (currentLanguage === 'te' ? 'ఆలస్యమైన కోట్' : currentLanguage === 'hi' ? 'विलंबित कोट' : 'Delayed quote')
          : (currentLanguage === 'te' ? 'సూచిక లైవ్ కోట్' : currentLanguage === 'hi' ? 'संकेतात्मक लाइव कोट' : 'Indicative live quote');
      metaEl.textContent = [changeText, stateText, timeText].filter(Boolean).join(' · ');
      metaEl.dataset.stale = String(stale || marketClosed);
    } catch (error) {
      priceEl.textContent = '—';
      metaEl.textContent = currentLanguage === 'te' ? 'WTI ధర అందుబాటులో లేదు' : currentLanguage === 'hi' ? 'WTI मूल्य उपलब्ध नहीं है' : 'WTI price temporarily unavailable';
      metaEl.dataset.stale = 'true';
    }
  }

  async function loadLiveMarketFeed() {
    if (!liveMarketPanel) return;
    try {
      const response = await fetch(LIVE_FEED_API);
      if (!response.ok) throw new Error('Live market feed unavailable');
      const data = await response.json();
      if (!data.enabled || !data.prices) { liveMarketPanel.hidden = true; return; }
      const p = data.prices;
      document.getElementById('liveUae24').textContent = formatMarketPrice(p.uae_24k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveUae22').textContent = formatMarketPrice(p.uae_22k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveBitcoin').textContent = formatMarketPrice(p.bitcoin_usd, 'USD', 'en-US');
      document.getElementById('liveGoldSpot').textContent = formatMarketPrice(p.gold_usd_oz, 'USD', 'en-US');
      const freshness = String(data.data_state?.status || 'unknown').toLowerCase();
      liveMarketBadge.textContent = freshness === 'fresh' ? (currentLanguage === 'hi' ? 'लाइव' : currentLanguage === 'te' ? 'లైవ్' : 'LIVE') : freshness === 'stale' ? (currentLanguage === 'hi' ? 'विलंबित' : currentLanguage === 'te' ? 'ఆలస్యం' : 'DELAYED') : (currentLanguage === 'hi' ? 'जाँचें' : currentLanguage === 'te' ? 'పరిశీలించండి' : 'CHECK');
      liveMarketBadge.classList.toggle('stale', freshness !== 'fresh');
      const stamp = data.price_as_of || data.updated_at;
      document.getElementById('liveMarketUpdated').textContent = stamp
        ? (currentLanguage === 'te' ? 'ధర సమయం: ' : currentLanguage === 'hi' ? 'कीमत का समय: ' : 'Price time: ') + new Date(stamp).toLocaleTimeString(currentLanguage === 'te' ? 'te-IN' : currentLanguage === 'hi' ? 'hi-IN' : 'en-AE', { hour: '2-digit', minute: '2-digit' })
        : (currentLanguage === 'te' ? 'ధర సమయం అందుబాటులో లేదు' : currentLanguage === 'hi' ? 'कीमत का समय उपलब्ध नहीं है' : 'Price time unavailable');
      liveMarketPanel.dataset.loaded = 'true';
      liveMarketPanel.hidden = false;
      mountWtiTradingViewWidget();
    } catch (error) {
      // Keep the panel hidden until a valid, enabled feed is received.
      if (!liveMarketPanel.dataset.loaded) liveMarketPanel.hidden = true;
    }
  }


  // Keep displayed headlines compact without inventing or changing reported facts.
  // The current PIB RSS feed supplies headlines and links only, not article text.
  function compactHeadline(value, maxLength = 145) {
    const headline = String(value || '').replace(/\s+/g, ' ').trim();
    if (headline.length <= maxLength) return headline;
    const shortened = headline.slice(0, maxLength - 1);
    const boundary = shortened.lastIndexOf(' ');
    return (boundary > 90 ? shortened.slice(0, boundary) : shortened).trimEnd() + '…';
  }

  function formatNewsDate(value) {
    if (!value) return '';
    const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('Z') ? '' : 'Z'));
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(currentLanguage === 'hi' ? 'hi-IN' : currentLanguage === 'te' ? 'te-IN' : 'en-IN', {
      day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
    });
  }

  function displayHeadline(item) {
    return currentLanguage === 'hi' && item.title_hi ? item.title_hi : currentLanguage === 'te' && item.title_te ? item.title_te : item.title;
  }

  // The current page lives in the URL (?page=N) so refresh and Back keep it.
  let homepageNewsPage = Math.max(1, Number(new URLSearchParams(location.search).get('page')) || 1);
  window.addEventListener('popstate', () => {
    homepageNewsPage = Math.max(1, Number(new URLSearchParams(location.search).get('page')) || 1);
    if (window.__nbHomepageNewsItems) renderHomepageNews(window.__nbHomepageNewsItems);
  });
  const HOMEPAGE_NEWS_PAGE_SIZE = 50;

  function renderHomepageNews(items, updatedAt) {
    if (!newsList) return;
    newsList.replaceChildren();
    const latest = Array.isArray(items) ? items : [];
    window.__nbHomepageNewsItems = latest;
    if (!latest.length) {
      const empty = document.createElement('p');
      empty.className = 'news-loading';
      empty.textContent = currentLanguage === 'te' ? 'ప్రస్తుతం తాజా వార్తలు అందుబాటులో లేవు.' : currentLanguage === 'hi' ? 'अभी कोई नया अपडेट उपलब्ध नहीं है।' : 'No latest updates are available right now.';
      newsList.append(empty);
      if (breakingBox) breakingBox.hidden = true;
      return;
    }

    const newestDate = latest[0].created_at ? new Date(String(latest[0].created_at).replace(' ', 'T') + 'Z') : null;
    const ageMs = newestDate ? Date.now() - newestDate.getTime() : NaN;
    const isRecent = newestDate && !Number.isNaN(newestDate.getTime()) && ageMs >= 0 && ageMs <= 2 * 60 * 60 * 1000;
    if (breakingBox && breakingLink && breakingMeta) {
      breakingBox.hidden = false;
      breakingLabel.textContent = isRecent
        ? (currentLanguage === 'te' ? 'బ్రేకింగ్ న్యూస్' : currentLanguage === 'hi' ? 'ब्रेकिंग न्यूज़' : 'BREAKING NEWS')
        : (currentLanguage === 'te' ? 'తాజా అప్‌డేట్' : currentLanguage === 'hi' ? 'ताज़ा अपडेट' : 'LATEST UPDATE');
      breakingLink.href = 'news-article.html?slug=' + encodeURIComponent(latest[0].slug);
      breakingLink.textContent = displayHeadline(latest[0]);
      breakingLink.title = latest[0].title;
      breakingMeta.textContent = '';
    }

    // The newest headline is already in the Breaking/Latest banner, so the list starts from the second one.
    const listed = latest.slice(1);
    const totalPages = Math.max(1, Math.ceil(listed.length / HOMEPAGE_NEWS_PAGE_SIZE));
    homepageNewsPage = Math.min(Math.max(1, homepageNewsPage), totalPages);
    const pageItems = listed.slice((homepageNewsPage - 1) * HOMEPAGE_NEWS_PAGE_SIZE, homepageNewsPage * HOMEPAGE_NEWS_PAGE_SIZE);
    pageItems.forEach((item, index) => {
      const article = document.createElement('article');
      article.className = 'latest-news-item';
      const number = document.createElement('span');
      number.className = 'latest-news-number';
      number.textContent = String((homepageNewsPage - 1) * HOMEPAGE_NEWS_PAGE_SIZE + index + 1).padStart(2, '0');
      const content = document.createElement('div');
      content.className = 'latest-news-copy';
      const link = document.createElement('a');
      link.href = 'news-article.html?slug=' + encodeURIComponent(item.slug);
      link.textContent = displayHeadline(item);
      link.title = item.title;
      content.append(link);
      article.append(number, content);
      newsList.append(article);
    });

    const pagination = document.getElementById('newsPagination');
    if (pagination) {
      pagination.replaceChildren();
      if (totalPages > 1) {
        const makePageButton = (label, page, disabled, active = false) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.disabled = disabled;
          if (active) button.setAttribute('aria-current', 'page');
          button.addEventListener('click', () => {
            homepageNewsPage = page;
            const next = new URL(location.href);
            if (page > 1) next.searchParams.set('page', String(page)); else next.searchParams.delete('page');
            history.pushState(null, '', next);
            renderHomepageNews(latest);
            document.getElementById('homeNewsTitle')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          pagination.append(button);
        };
        makePageButton(currentLanguage === 'te' ? 'మునుపటి' : currentLanguage === 'hi' ? 'पिछला' : 'Previous', homepageNewsPage - 1, homepageNewsPage === 1);
        for (let page = 1; page <= totalPages; page++) makePageButton(String(page), page, false, page === homepageNewsPage);
        makePageButton(currentLanguage === 'te' ? 'తర్వాత' : currentLanguage === 'hi' ? 'अगला' : 'Next', homepageNewsPage + 1, homepageNewsPage === totalPages);
      }
    }

    const ticker = document.getElementById('trendingTicker');
    if (ticker) {
      ticker.replaceChildren();
      const track = document.createElement('div');
      track.className = 'trending-track';
      const headlines = latest.map(item => displayHeadline(item));
      [0, 1].forEach(() => headlines.forEach((headline, index) => {
        const link = document.createElement('a');
        link.href = 'news-article.html?slug=' + encodeURIComponent(latest[index].slug);
        link.textContent = headline;
        track.append(link);
      }));
      ticker.append(track);
      if (window.NBTickerFit) window.NBTickerFit(track);
    }
  }
  async function loadHomepageNews(event) {
    const fresh = Boolean(event && event.type === 'click');
    if (!newsList) return;
    const refreshButton = document.getElementById('refreshNews');
    if (refreshButton) refreshButton.disabled = true;
    try {
      const response = await fetch(NEWS_API, { cache: fresh ? 'no-cache' : 'default' });
      if (!response.ok) throw new Error('News service unavailable');
      const data = await response.json();
      if (!Array.isArray(data.posts)) throw new Error('Invalid news response');
      renderHomepageNews(data.posts);
      const newest = data.posts[0] || {};
      const stamp = newest.updated_at || newest.created_at || '';
      if (newsUpdated) { newsUpdated.dataset.timestamp = stamp; newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : currentLanguage === 'hi' ? 'अंतिम अपडेट: ' : 'Last updated: ') + formatNewsDate(stamp); }
    } catch (error) {
      if (!newsList.children.length || newsList.querySelector('.news-loading')) {
        const message = document.createElement('p');
        message.className = 'news-loading';
        message.textContent = currentLanguage === 'te' ? 'వార్తలను ఇప్పుడే లోడ్ చేయలేకపోయాం. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.' : currentLanguage === 'hi' ? 'समाचार अभी लोड नहीं हो सके। कृपया थोड़ी देर बाद फिर प्रयास करें।' : 'Could not load news right now. Please try again shortly.';
        newsList.replaceChildren(message);
      }
    } finally {
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  window.__nbRefreshHomepageNewsLanguage = () => {
    if (window.__nbHomepageNewsItems) renderHomepageNews(window.__nbHomepageNewsItems);
    if (newsUpdated) newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : currentLanguage === 'hi' ? 'अंतिम अपडेट: ' : 'Last updated: ') + formatNewsDate(newsUpdated.dataset.timestamp);
  };
  const refreshNewsButton = document.getElementById('refreshNews');
  if (refreshNewsButton) refreshNewsButton.addEventListener('click', loadHomepageNews);
  if (liveMarketPanel) {
    loadLiveMarketFeed();
    window.setInterval(() => { if (document.visibilityState === 'visible') loadLiveMarketFeed(); }, 20 * 60 * 1000);
  }
  loadHomepageAnnouncement();
  if (newsList) {
    loadHomepageNews();
    window.setInterval(() => {
      if (document.visibilityState === 'visible') loadHomepageNews();
    }, 20 * 60 * 1000);
  }


})();