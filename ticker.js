// Trending headline ticker shared by every page except the homepage
// (the homepage renders its ticker from the news list it already loads).
(() => {
  "use strict";
  const host = document.getElementById("trendingTicker");
  if (!host || host.dataset.managed === "homepage") return;
  const url = window.NB_API + "/posts?category=news&view=headlines&limit=12";
  let posts = [], loadSequence = 0;
  const lang = () => (["en", "te", "hi"].includes(document.documentElement.lang) ? document.documentElement.lang : "en");
  const headline = (item) => lang() === "hi" ? (item.title_hi || "अनुवाद तैयार किया जा रहा है।") : lang() === "te" ? (item.title_te || "అనువాదం సిద్ధమవుతోంది.") : (item.title || "");
  async function translateHeadlines(items, language) {
    if (language === "en") return;
    const pending = items.filter(item => item.title && !item["title_" + language]);
    if (!pending.length) return;
    const response = await fetch(window.NB_API + "/translate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: pending.map(item => item.title), target_lang: language })
    });
    if (!response.ok) return;
    const data = await response.json(), values = Array.isArray(data.translations) ? data.translations : [];
    pending.forEach((item, index) => { const translated = String(values[index] || "").trim(); if (translated) item["title_" + language] = translated; });
  }
  function render() {
    if (!posts.length) return;
    const track = document.createElement("div");
    track.className = "trending-track";
    // The list is rendered twice so the CSS marquee can loop seamlessly.
    for (let pass = 0; pass < 2; pass++) {
      for (const item of posts) {
        const a = document.createElement("a");
        a.href = "/news-article.html?slug=" + encodeURIComponent(item.slug || "");
        a.textContent = headline(item);
        if (pass) a.setAttribute("aria-hidden", "true"), a.tabIndex = -1;
        track.append(a);
      }
    }
    host.replaceChildren(track);
    if (window.NBTickerFit) window.NBTickerFit(track);
  }
  async function load() {
    const sequence = ++loadSequence, requestedLanguage = lang();
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Ticker unavailable");
      const data = await response.json();
      const nextPosts = Array.isArray(data.posts) ? data.posts : [];
      await translateHeadlines(nextPosts, requestedLanguage);
      if (sequence !== loadSequence || requestedLanguage !== lang()) return;
      posts = nextPosts;
      render();
    } catch (error) {
      if (sequence !== loadSequence) return;
      if (posts.length) render();
      else host.textContent = lang() === "te" ? "తాజా వార్తలు త్వరలో అందుబాటులో ఉంటాయి" : lang() === "hi" ? "ताज़ा समाचार जल्द ही यहाँ दिखाई देंगे" : "Latest news will appear here shortly";
    }
  }
  // The headlines already loaded hold every stored translation, so a language
  // switch redraws them at once instead of fetching the feed again. Only titles
  // still missing in that language are sent to /translate, once per page view.
  async function switchLanguage() {
    if (!posts.length) return load();
    const sequence = ++loadSequence, requestedLanguage = lang();
    render();
    try { await translateHeadlines(posts, requestedLanguage); } catch (error) { return; }
    if (sequence === loadSequence && requestedLanguage === lang()) render();
  }
  load();
  document.addEventListener("nb:languagechange", switchLanguage);
  setInterval(() => { if (document.visibilityState === "visible") load(); }, 20 * 60 * 1000);
})();
