// Trending headline ticker shared by every page except the homepage
// (the homepage renders its ticker from the news list it already loads).
(() => {
  "use strict";
  const host = document.getElementById("trendingTicker");
  if (!host || host.dataset.managed === "homepage") return;
  const url = window.NB_API + "/posts?category=news&view=headlines&limit=12";
  let posts = [];
  const lang = () => (["en", "te", "hi"].includes(document.documentElement.lang) ? document.documentElement.lang : "en");
  const headline = (item) => (lang() === "hi" && item.title_hi) || (lang() === "te" && item.title_te) || item.title || "";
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
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Ticker unavailable");
      const data = await response.json();
      posts = Array.isArray(data.posts) ? data.posts : [];
      render();
    } catch (error) {
      if (!posts.length) host.textContent = lang() === "te" ? "తాజా వార్తలు త్వరలో అందుబాటులో ఉంటాయి" : lang() === "hi" ? "ताज़ा समाचार जल्द ही यहाँ दिखाई देंगे" : "Latest news will appear here shortly";
    }
  }
  load();
  document.addEventListener("nb:languagechange", render);
  setInterval(() => { if (document.visibilityState === "visible") load(); }, 20 * 60 * 1000);
})();
