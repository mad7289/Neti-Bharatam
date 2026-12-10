(() => {
  const languageButton = document.getElementById('languageButton');
  const languageKey = 'netibharatam-language';
  const viewLinks = document.querySelectorAll('[data-view]');
  const views = document.querySelectorAll('.view-panel');
  const footer = document.querySelector('.site-footer');
  const marketLinks = document.querySelectorAll('[data-market]');
  const detailPanels = document.querySelectorAll('.detail-panel');
  let currentLanguage = 'en';

  try {
    const savedLanguage = localStorage.getItem(languageKey);
    if (savedLanguage === 'en' || savedLanguage === 'te' || savedLanguage === 'hi') currentLanguage = savedLanguage;
  } catch (error) {}

  const hindi={"Education":"शिक्षा","Indian Markets":"भारतीय बाज़ार","Global Markets":"वैश्विक बाज़ार","About":"हमारे बारे में","Contact":"संपर्क","Privacy":"गोपनीयता","Latest News":"ताज़ा समाचार","TRENDING":"ट्रेंडिंग","Stories":"कहानियाँ","Science":"विज्ञान","Maths":"गणित","Career Guidance":"करियर मार्गदर्शन","Latest Story":"नवीनतम कहानी","Previous Stories":"पिछली कहानियाँ","Share post":"पोस्ट साझा करें","ORIGINAL UPDATE":"मूल अपडेट","CONTINUED UPDATE":"आगे का अपडेट","Published: ":"प्रकाशित: ","Post comment":"टिप्पणी पोस्ट करें","Comments ":"टिप्पणियाँ ","Today's India. Tomorrow's Knowledge.":"आज का भारत। कल का ज्ञान।","Search all NetiBharatam posts":"Neti Bharatam की पोस्ट खोजें"};
  const nextLanguage={en:'te',te:'hi',hi:'en'};
  function applyLanguage(language) {
    currentLanguage = language;
    document.documentElement.lang = language;
    document.querySelectorAll('[data-en]').forEach((element) => {
      const value=language==='hi'?(element.dataset.hi||hindi[element.dataset.en]||element.dataset.en):(element.dataset[language]||element.dataset.en);
      if(value!==undefined)element.textContent=value;
    });
    languageButton.textContent = language==='en'?'తెలుగు':language==='te'?'हिन्दी':'English';
    languageButton.setAttribute('aria-label','Switch language');
    try { localStorage.setItem(languageKey, language); } catch (error) {}
    if (window.__nbRefreshHomepageNewsLanguage) window.__nbRefreshHomepageNewsLanguage();
  }

  function showView(viewId) {
    views.forEach((view) => { view.hidden = view.id !== viewId; });
    detailPanels.forEach((panel) => { panel.hidden = true; });
    footer.hidden = false;
    if (viewId) history.replaceState(null, '', '#' + viewId);
  }

  viewLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showView(link.dataset.view);
    });
  });

  marketLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      detailPanels.forEach((panel) => { panel.hidden = panel.id !== link.dataset.market; });
      history.replaceState(null, '', '#' + link.dataset.market);
    });
  });

  document.getElementById('homeLink').addEventListener('click', (event) => {
    event.preventDefault();
    views.forEach((view) => { view.hidden = true; });
    detailPanels.forEach((panel) => { panel.hidden = true; });
    footer.hidden = true;
    history.replaceState(null, '', location.pathname);
  });

  languageButton.addEventListener('click', () => {
    applyLanguage(nextLanguage[currentLanguage]);
  });

  document.getElementById('currentYear').textContent = new Date().getFullYear();
  applyLanguage(currentLanguage);

  // Homepage news is loaded from Neti Bharatam's own published News Desk articles.
  // Article reading stays on this website; sources are credited within each article.
  const NEWS_API = 'https://netibharatam-api.vmadhu430.workers.dev/posts?category=news';
  const newsList = document.getElementById('latestNewsList');
  const breakingBox = document.getElementById('breakingNews');
  const breakingLink = document.getElementById('breakingLink');
  const breakingMeta = document.getElementById('breakingMeta');
  const breakingLabel = document.getElementById('breakingLabel');
  const newsUpdated = document.getElementById('newsUpdated');

  // Homepage Live Feed: the Worker caches the upstream spot feed and its visibility setting.
  const LIVE_FEED_API = 'https://netibharatam-api.vmadhu430.workers.dev/live-feed';
  const liveMarketPanel = document.getElementById('liveMarketFeed');
  const liveMarketBadge = document.getElementById('liveMarketBadge');
  function formatMarketPrice(value, currency, locale) {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value));
  }
  async function loadLiveMarketFeed() {
    if (!liveMarketPanel) return;
    try {
      const response = await fetch(LIVE_FEED_API, { cache: 'no-store' });
      if (!response.ok) throw new Error('Live market feed unavailable');
      const data = await response.json();
      if (!data.enabled || !data.prices) { liveMarketPanel.hidden = true; return; }
      const p = data.prices;
      document.getElementById('liveUae24').textContent = formatMarketPrice(p.uae_24k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveUae22').textContent = formatMarketPrice(p.uae_22k_aed_g, 'AED', 'en-AE');
      document.getElementById('liveBitcoin').textContent = formatMarketPrice(p.bitcoin_usd, 'USD', 'en-US');
      document.getElementById('liveGoldSpot').textContent = formatMarketPrice(p.gold_usd_oz, 'USD', 'en-US');
      const freshness = String(data.data_state?.status || 'unknown').toLowerCase();
      liveMarketBadge.textContent = freshness === 'fresh' ? 'LIVE' : freshness === 'stale' ? 'DELAYED' : 'CHECK';
      liveMarketBadge.classList.toggle('stale', freshness !== 'fresh');
      const stamp = data.price_as_of || data.updated_at;
      document.getElementById('liveMarketUpdated').textContent = stamp
        ? (currentLanguage === 'te' ? 'ధర సమయం: ' : 'Price time: ') + new Date(stamp).toLocaleTimeString(currentLanguage === 'te' ? 'te-IN' : 'en-AE', { hour: '2-digit', minute: '2-digit' })
        : (currentLanguage === 'te' ? 'ధర సమయం అందుబాటులో లేదు' : 'Price time unavailable');
      liveMarketPanel.dataset.loaded = 'true';
      liveMarketPanel.hidden = false;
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

  let homepageNewsPage = 1;
  const HOMEPAGE_NEWS_PAGE_SIZE = 50;

  function renderHomepageNews(items, updatedAt) {
    if (!newsList) return;
    newsList.replaceChildren();
    const latest = Array.isArray(items) ? items : [];
    window.__nbHomepageNewsItems = latest;
    if (!latest.length) {
      const empty = document.createElement('p');
      empty.className = 'news-loading';
      empty.textContent = currentLanguage === 'te' ? 'ప్రస్తుతం తాజా వార్తలు అందుబాటులో లేవు.' : 'No latest updates are available right now.';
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
        ? (currentLanguage === 'te' ? 'బ్రేకింగ్ న్యూస్' : 'BREAKING NEWS')
        : (currentLanguage === 'te' ? 'తాజా అప్‌డేట్' : 'LATEST UPDATE');
      breakingLink.href = 'news-article.html?slug=' + encodeURIComponent(latest[0].slug);
      breakingLink.textContent = displayHeadline(latest[0]);
      breakingLink.title = latest[0].title;
      breakingMeta.textContent = '';
    }

    const totalPages = Math.max(1, Math.ceil(latest.length / HOMEPAGE_NEWS_PAGE_SIZE));
    homepageNewsPage = Math.min(Math.max(1, homepageNewsPage), totalPages);
    const pageItems = latest.slice((homepageNewsPage - 1) * HOMEPAGE_NEWS_PAGE_SIZE, homepageNewsPage * HOMEPAGE_NEWS_PAGE_SIZE);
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
            renderHomepageNews(latest);
            document.getElementById('homeNewsTitle')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          pagination.append(button);
        };
        makePageButton(currentLanguage === 'te' ? 'మునుపటి' : 'Previous', homepageNewsPage - 1, homepageNewsPage === 1);
        for (let page = 1; page <= totalPages; page++) makePageButton(String(page), page, false, page === homepageNewsPage);
        makePageButton(currentLanguage === 'te' ? 'తర్వాత' : 'Next', homepageNewsPage + 1, homepageNewsPage === totalPages);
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
    }
  }
  async function loadHomepageNews() {
    if (!newsList) return;
    const refreshButton = document.getElementById('refreshNews');
    if (refreshButton) refreshButton.disabled = true;
    try {
      const response = await fetch(NEWS_API, { cache: 'no-store' });
      if (!response.ok) throw new Error('News service unavailable');
      const data = await response.json();
      if (!Array.isArray(data.posts)) throw new Error('Invalid news response');
      homepageNewsPage = 1;
      renderHomepageNews(data.posts);
      const newest = data.posts[0] || {};
      const stamp = newest.updated_at || newest.created_at || '';
      if (newsUpdated) { newsUpdated.dataset.timestamp = stamp; newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : 'Last updated: ') + formatNewsDate(stamp); }
    } catch (error) {
      if (!newsList.children.length || newsList.querySelector('.news-loading')) {
        const message = document.createElement('p');
        message.className = 'news-loading';
        message.textContent = currentLanguage === 'te' ? 'వార్తలను ఇప్పుడే లోడ్ చేయలేకపోయాం. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.' : 'Could not load news right now. Please try again shortly.';
        newsList.replaceChildren(message);
      }
    } finally {
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  window.__nbRefreshHomepageNewsLanguage = () => {
    if (window.__nbHomepageNewsItems) renderHomepageNews(window.__nbHomepageNewsItems);
    if (newsUpdated) newsUpdated.textContent = (currentLanguage === 'te' ? 'చివరిగా అప్‌డేట్: ' : 'Last updated: ') + formatNewsDate(newsUpdated.dataset.timestamp);
  };
  const refreshNewsButton = document.getElementById('refreshNews');
  if (refreshNewsButton) refreshNewsButton.addEventListener('click', loadHomepageNews);
  if (liveMarketPanel) {
    loadLiveMarketFeed();
    window.setInterval(() => { if (document.visibilityState === 'visible') loadLiveMarketFeed(); }, 60 * 1000);
  }
  if (newsList) {
    loadHomepageNews();
    window.setInterval(() => {
      if (document.visibilityState === 'visible') loadHomepageNews();
    }, 5 * 60 * 1000);
  }


  const initialHash = location.hash.slice(1);
  if (['education', 'indian-markets', 'global-markets'].includes(initialHash)) {
    showView(initialHash);
  } else if (['nifty', 'stocks', 'sensex', 'bank-nifty'].includes(initialHash)) {
    showView('indian-markets');
    detailPanels.forEach((panel) => { panel.hidden = panel.id !== initialHash; });
  } else {
    views.forEach((view) => { view.hidden = true; });
    footer.hidden = true;
  }
})();